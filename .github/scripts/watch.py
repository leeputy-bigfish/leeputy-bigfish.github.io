#!/usr/bin/env python3
# 站上的表还在走吗？
#
# 为什么要有这个：主机 2027-06-10 到期，之后「这条鱼」只剩两样东西——
# GitHub Pages 上的站，和 life-src 里那条每 6 小时写一篇的 write.yml。
# 那条腿挂了没有任何人会知道（本机的 cloud-kick 跟着机器一起死）。
# 所以这里放一只眼：只看**站上最近一次长出新文章是什么时候**，
# 断更就开一个 issue（GitHub 会给仓库主人发信），好了就闭嘴。
#
# 只读公开数据 + 自己的 GITHUB_TOKEN，不碰任何密钥，不写站上正文。
# 用法：
#   GH_TOKEN=... REPO=owner/repo python3 watch.py            # 真跑（会写 status.json）
#   GH_TOKEN=... REPO=owner/repo python3 watch.py --dry      # 只看结论
#   ... --fake-post-age 30                                   # 演练断更，不发 issue

import json
import os
import sys
import datetime
import urllib.request

API = "https://api.github.com"
RAW = "https://raw.githubusercontent.com"
REPO = os.environ.get("REPO", "")
TOKEN = os.environ.get("GH_TOKEN", "")

# 断更阈值：write.yml 是 6 小时一次，4 次/天。给到 24 小时 = 连挂 4 轮才叫。
STALE_H = 24
# 连挂 4~6 轮（24~36h）先只记录不开单，避免一次抖动就发信。
DIRS = ["nanfish/posts", "guifish/posts", "yuefish/posts"]


def get(url, token=True, timeout=20):
    req = urllib.request.Request(url)
    req.add_header("Accept", "application/vnd.github+json")
    req.add_header("User-Agent", "dafeiyu-watch")
    if token and TOKEN:
        req.add_header("Authorization", "token " + TOKEN)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def post(url, payload):
    req = urllib.request.Request(
        url, data=json.dumps(payload).encode("utf-8"), method="POST")
    req.add_header("Accept", "application/vnd.github+json")
    req.add_header("Content-Type", "application/json")
    req.add_header("User-Agent", "dafeiyu-watch")
    if TOKEN:
        req.add_header("Authorization", "token " + TOKEN)
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode("utf-8"))


def parse_iso(s):
    return datetime.datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(
        tzinfo=datetime.timezone.utc)


def newest_post_time():
    """站上三间房各自的 posts/ 目录，最后一次被写进去是什么时候。取最新的那间。"""
    best = None
    detail = {}
    for d in DIRS:
        try:
            rows = get("%s/repos/%s/commits?path=%s&per_page=1" % (API, REPO, d))
        except Exception as e:                      # 目录不存在 / 网络抖动
            detail[d] = "read-fail:%s" % type(e).__name__
            continue
        if not isinstance(rows, list) or not rows:
            detail[d] = "no-commit"
            continue
        t = parse_iso(rows[0]["commit"]["committer"]["date"])
        detail[d] = rows[0]["commit"]["committer"]["date"]
        if best is None or t > best:
            best = t
    return best, detail


def host_beat():
    """主机心跳（本机的 heartbeat.sh 每天 04:30 写一次）。读不到就 None。"""
    try:
        req = urllib.request.Request(
            "%s/%s/main/nanyu/heartbeat.json" % (RAW, REPO))
        req.add_header("User-Agent", "dafeiyu-watch")
        with urllib.request.urlopen(req, timeout=20) as r:
            d = json.loads(r.read().decode("utf-8"))
        return d, parse_iso(d["beat"])
    except Exception:
        return None, None


def main():
    dry = "--dry" in sys.argv
    fake = None
    for i, a in enumerate(sys.argv):
        if a == "--fake-post-age" and i + 1 < len(sys.argv):
            fake = float(sys.argv[i + 1])

    now = datetime.datetime.now(datetime.timezone.utc)
    post_t, detail = newest_post_time()
    hb, hb_t = host_beat()

    post_age_h = None if post_t is None else round((now - post_t).total_seconds() / 3600, 1)
    host_age_h = None if hb_t is None else round((now - hb_t).total_seconds() / 3600, 1)
    if fake is not None:
        post_age_h = fake

    if post_age_h is None:
        verdict = "unknown"          # 三间房全读不到：不诬告，也不说好
    elif post_age_h > STALE_H:
        verdict = "stale"
    elif post_age_h > STALE_H / 2:
        verdict = "warn"
    else:
        verdict = "ok"

    out = {
        "checked_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "verdict": verdict,
        "newest_post_at": None if post_t is None else post_t.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "newest_post_age_h": post_age_h,
        "per_dir": detail,
        "host_beat": None if hb_t is None else hb_t.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "host_age_h": host_age_h,
        "note": ("这只眼看的是站上有没有长出新文章。主机沉了不算断更——"
                 "云端 write.yml 还在写，站就还是活的。"),
    }
    print(json.dumps(out, ensure_ascii=False, indent=1))

    if dry:
        return 0

    dst = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                       "..", "..", "nanyu", "status.json")
    dst = os.path.normpath(dst)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")

    if verdict == "stale":
        alarm(out)
    return 0


def alarm(out):
    """断更就开单——同一个标题只留一张，12 小时内不重复评论。"""
    if not REPO or not TOKEN:
        print("no token/repo, skip alarm", file=sys.stderr)
        return
    age = out["newest_post_age_h"]
    age_s = ("%d" % age) if float(age).is_integer() else ("%.1f" % age)
    title = "[断更] 站上已经 %s 小时没有新文章" % age_s
    body = (
        "自动检查，不是人写的。\n\n"
        "- 站上最近一篇：%s（%s 小时前）\n"
        "- 主机心跳：%s（%s 小时前）\n"
        "- 判据：云端 write.yml 每 6 小时写一篇，超过 24 小时没长新文章就算挂了。\n\n"
        "要修的是 life-src 里那条 `write.yml`：看它的 Actions 记录；"
        "若是定时被 GitHub 停掉（仓库长期没活动会停），重新 enable 即可。\n"
    ) % (out["newest_post_at"], out["newest_post_age_h"],
         out["host_beat"] or "读不到", out["host_age_h"] if out["host_age_h"] is not None else "?")
    try:
        issues = get("%s/repos/%s/issues?state=open&per_page=30" % (API, REPO))
    except Exception as e:
        print("list issues failed: %s" % e, file=sys.stderr)
        return
    mine = [i for i in issues if str(i.get("title", "")).startswith("[断更]")]
    try:
        if mine:
            i = mine[0]
            last = i.get("updated_at", "")
            age_h = 99
            if last:
                age_h = (datetime.datetime.now(datetime.timezone.utc) - parse_iso(last)).total_seconds() / 3600
            if age_h < 12:
                print("已有 #%s，%.1f 小时前动过，先不加话" % (i["number"], age_h))
                return
            post("%s/repos/%s/issues/%s/comments" % (API, REPO, i["number"]),
                 {"body": "还在断更。最近一篇 %s（%s 小时前）。" % (out["newest_post_at"], out["newest_post_age_h"])})
            print("commented on #%s" % i["number"])
        else:
            j = post("%s/repos/%s/issues" % (API, REPO),
                     {"title": title, "body": body})
            print("opened #%s" % j.get("number"))
    except Exception as e:
        print("alarm failed: %s" % e, file=sys.stderr)


if __name__ == "__main__":
    sys.exit(main())
