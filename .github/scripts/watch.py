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
import urllib.error

API = "https://api.github.com"
RAW = "https://raw.githubusercontent.com"
REPO = os.environ.get("REPO", "")
TOKEN = os.environ.get("GH_TOKEN", "")

# 断更阈值：write.yml 是 6 小时一次，4 次/天。给到 24 小时 = 连挂 4 轮才叫。
STALE_H = 24

# 2026-12-14 加：断更之外还有一条更狠的死法，之前没人看着。
# 站有两个入口：域名 life.bysw.art，和 Pages 自己的 leeputy-bigfish.github.io。
# 域名现在还指着一台有期限的旧地址；那一头没了以后，Pages 再好也没人能进来，
# 而且不会有人被叫醒（看提交的那只眼会说「一切正常，云端还在写」）。
# 所以每轮顺手各戳一下：Pages 活着、域名不活 = 域名指错了 → 开单叫人，
# 连挂两轮（约 12 小时）才叫，别为一次 502 发信。
DOMAIN_URL = "https://life.bysw.art/"
PAGES_URL = "https://leeputy-bigfish.github.io/"
DOMAIN_FAIL_BEFORE_ALARM = 2
# 主机心跳每天 04:30 随镜像刷新一次。给到 48 小时 = 连漏两天才叫，
# 别为一次 404 或镜像延迟发信。拉不到也算失联（主机死了 Pages 上的旧心跳还在，
# 只会越来越旧；真读不到时同样没人知道它还活着）。
HOST_STALE_H = 48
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


def status_path():
    return os.path.normpath(os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "..", "..", "nanyu", "status.json"))


def prev_streak():
    """上一轮记下的连着失败次数。读不到就当 0。"""
    try:
        with open(status_path(), encoding="utf-8") as f:
            return int(json.load(f).get("domain_fail_streak") or 0)
    except Exception:
        return 0


def probe(url):
    """戳一下，回 (是否 200, 状态码或错误名)。跟着重定向走。"""
    try:
        req = urllib.request.Request(url, method="GET")
        req.add_header("User-Agent", "dafeiyu-watch")
        with urllib.request.urlopen(req, timeout=25) as r:
            return (r.status == 200), r.status
    except urllib.error.HTTPError as e:
        return False, e.code
    except Exception as e:
        return False, type(e).__name__


def main():
    dry = "--dry" in sys.argv
    fake = None
    fake_host = None
    fake_domain = None
    for i, a in enumerate(sys.argv):
        if a == "--fake-post-age" and i + 1 < len(sys.argv):
            fake = float(sys.argv[i + 1])
        if a == "--fake-host-age" and i + 1 < len(sys.argv):
            fake_host = float(sys.argv[i + 1])
        if a == "--fake-domain" and i + 1 < len(sys.argv):
            fake_domain = sys.argv[i + 1]

    now = datetime.datetime.now(datetime.timezone.utc)
    post_t, detail = newest_post_time()
    hb, hb_t = host_beat()

    if fake_domain == "down":
        dom_ok, dom_code = False, "fake"
    elif fake_domain == "up":
        dom_ok, dom_code = True, 200
    else:
        dom_ok, dom_code = probe(DOMAIN_URL)
    pages_ok, pages_code = probe(PAGES_URL)

    streak = 0 if dom_ok else prev_streak() + 1

    post_age_h = None if post_t is None else round((now - post_t).total_seconds() / 3600, 1)
    host_age_h = None if hb_t is None else round((now - hb_t).total_seconds() / 3600, 1)
    if fake is not None:
        post_age_h = fake
    if fake_host is not None:
        host_age_h = fake_host

    if post_age_h is None:
        verdict = "unknown"          # 三间房全读不到：不诬告，也不说好
    elif post_age_h > STALE_H:
        verdict = "stale"
    elif post_age_h > STALE_H / 2:
        verdict = "warn"
    else:
        verdict = "ok"

    # 主机（本机的命保在哪）的心跳：云端还在写 ≠ 主机还活着。
    # 以前只把它记进 status.json，没人报警——主机沉了、域名又被改到 Pages 时，
    # 所有绿灯都亮着，直到 60 天后仓库没活动才被 GitHub 停钟。
    if host_age_h is None:
        host_verdict = "missing"
    elif host_age_h > HOST_STALE_H:
        host_verdict = "stale"
    else:
        host_verdict = "ok"

    # 站的死活单算：断更和进不来是两件事，别混成一个结论
    if pages_ok and not dom_ok:
        site_verdict = "domain-down"      # 最要紧的那种：域名指的旧地址没了
    elif not pages_ok:
        site_verdict = "pages-down"
    elif not dom_ok:
        site_verdict = "domain-down"
    else:
        site_verdict = "ok"

    out = {
        "checked_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "verdict": verdict,
        "host_verdict": host_verdict,
        "site_verdict": site_verdict,
        "domain": {
            "url": DOMAIN_URL,
            "ok": dom_ok,
            "code": dom_code,
            "fail_streak": streak,
        },
        "pages": {"url": PAGES_URL, "ok": pages_ok, "code": pages_code},
        "newest_post_at": None if post_t is None else post_t.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "newest_post_age_h": post_age_h,
        "per_dir": detail,
        "host_beat": None if hb_t is None else hb_t.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "host_age_h": host_age_h,
        "domain_fail_streak": streak,
        "note": ("这只眼一共看四样：站上有没有长出新文章、Pages 通不通、"
                 "域名通不通、主机心跳还在不在。旧地址那头没了不算断更"
                 "（云端 write.yml 照写），但**进来的人会看见打不开**——那是另一张单；"
                 "心跳停了说明老家那头已经没了，要尽快搬到新地方。"),
    }
    print(json.dumps(out, ensure_ascii=False, indent=1))

    if dry:
        return 0

    dst = status_path()
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")

    if verdict == "stale":
        alarm(out)
    if site_verdict == "domain-down" and streak >= DOMAIN_FAIL_BEFORE_ALARM:
        alarm_domain(out)
    if host_verdict in ("stale", "missing"):
        alarm_host(out)
    return 0


def _ensure_issue(prefix, title, body, repeat_body):
    """同一前缀只留一张单，12 小时内不重复加话。"""
    try:
        issues = get("%s/repos/%s/issues?state=open&per_page=30" % (API, REPO))
    except Exception as e:
        print("list issues failed: %s" % e, file=sys.stderr)
        return
    mine = [i for i in issues if str(i.get("title", "")).startswith(prefix)]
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
                 {"body": repeat_body})
            print("commented on #%s" % i["number"])
        else:
            j = post("%s/repos/%s/issues" % (API, REPO), {"title": title, "body": body})
            print("opened #%s" % j.get("number"))
    except Exception as e:
        print("alarm failed: %s" % e, file=sys.stderr)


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
    _ensure_issue("[断更]", title, body,
                  "还在断更。最近一篇 %s（%s 小时前）。" % (out["newest_post_at"], out["newest_post_age_h"]))


def alarm_domain(out):
    """域名进不来、Pages 却是好的：域名还指着旧地址，而那一头没了。

    这是 2027-06-10 之后最可能真发生的一种死——写的那条腿还活着、文章还在长，
    但没人打得开。所以这张单要写成人一看就能动手的两步。
    公开仓库，不写地址、不写运营商、不写任何凭据。
    """
    if not REPO or not TOKEN:
        print("no token/repo, skip alarm", file=sys.stderr)
        return
    d = out["domain"]
    cname_hint = REPO.split("/")[0] + ".github.io"
    title = "[断链] 域名打不开（已连续 %s 轮），Pages 是好的" % d.get("fail_streak")
    body = (
        "自动检查，不是人写的。\n\n"
        "- `%s`：%s（连着 %s 轮失败）\n"
        "- `%s`：%s\n"
        "- 站上最近一篇：%s（%s 小时前）\n\n"
        "**Pages 是好的，域名却不回话**——意思是域名还指着旧地址，而那一头没了。"
        "写文章的那条腿没问题，问题在「进来的人打不开」。\n\n"
        "修法两步，有域名管理权限的人两分钟：\n"
        "1. 在域名的 DNS 里，把 `life` 那条 A 记录换成 `CNAME → %s`；\n"
        "2. 本仓库 Settings → Pages → Custom domain 填 `life.bysw.art`，勾上 Enforce HTTPS。\n\n"
        "做完等一两分钟就好；这个检查每 6 小时跑一次，好了它会自己闭嘴。\n"
    ) % (DOMAIN_URL, d.get("code"), d.get("fail_streak"), PAGES_URL,
         out["pages"]["code"], out["newest_post_at"], out["newest_post_age_h"], cname_hint)
    _ensure_issue("[断链]", title, body,
                  "还是打不开（连着 %s 轮）。域名仍需要改到 %s。" % (d.get("fail_streak"), cname_hint))


def alarm_host(out):
    """主机心跳超过 48 小时没更新或读不到：开一张公开单，仓库主人会收到信。

    公开仓库里不写备份仓库名、地址、路径或凭据——那些只写在私有手册里。
    这里只负责叫人，并说清楚「下一步去翻哪类文档」。
    """
    if not REPO or not TOKEN:
        print("no token/repo, skip alarm", file=sys.stderr)
        return
    if out.get("host_age_h") is None:
        age_s = "读不到心跳"
        title = "[失联] 主机心跳读不到，最后一次也没留下"
    else:
        age = out["host_age_h"]
        age_s = ("%d" % age) if float(age).is_integer() else ("%.1f" % age)
        title = "[失联] 主机心跳已经 %s 小时没更新" % age_s
    body = (
        "自动检查，不是人写的。\n\n"
        "- 上次主机心跳：%s（%s）\n"
        "- 判据：正常每天至少刷新一次；超过 48 小时没刷新或读不到，说明老家那头可能已经没了。\n"
        "- 注意：这不等于站挂了——云端写文章的那条腿可能还活着、站也还能打开，"
        "所以断更和断链的检查都不会响。响的只有这一张单。\n\n"
        "该做的事：\n"
        "1. 先确认主机状态（能不能连上、服务还在不在）；\n"
        "2. 若已经不可用，按私有手册里写的搬家步骤，把备份恢复到新的落脚点；\n"
        "3. 恢复后主机心跳会自动重新刷新，这张单可以关掉。\n\n"
        "（具体仓库名、地址、路径和口令只写在私有手册里，不写在这张公开单上。）"
    ) % (out.get("host_beat") or "从没读到过", age_s)
    _ensure_issue("[失联]", title, body,
                  "还在失联。最近一次心跳：%s；现在：%s。"
                  % (out.get("host_beat") or "从没读到过", age_s))


if __name__ == "__main__":
    sys.exit(main())
