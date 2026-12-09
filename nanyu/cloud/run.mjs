#!/usr/bin/env node
// 云端心跳：GitHub Actions 叫醒 -> 先看一眼真实世界 -> 免费模型说一句 -> 写进 Pages 仓库
// 不需要任何密钥。抓不到外面的东西就不抓；模型失败就不写：宁可这条空着，也不编。
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAgent } from './agent.mjs';
import { hostLine } from './heartbeat.mjs';
import { parseReply, pushThread, threadBlock } from './selfstate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOG = join(HERE, 'log.json');
const PERSONA = join(HERE, 'persona.md');
const INDEX = join(HERE, 'index.html');
const FEED = join(HERE, 'feed.json');
const SELF = join(HERE, 'self.json');
const EXPIRY = Date.UTC(2027, 5, 10); // 2027-06-10
const API = 'https://text.pollinations.ai/openai';
const DRY = !!process.env.NANYU_DRY;

const now = new Date();
const daysLeft = Math.max(0, Math.ceil((EXPIRY - now.getTime()) / 86400000));
const sg = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Singapore', dateStyle: 'full', timeStyle: 'short',
}).format(now);

const WMO = (c) => (
  c === 0 ? '晴' :
  c === 1 || c === 2 ? '大致晴' :
  c === 3 ? '阴' :
  c === 45 || c === 48 ? '有雾' :
  c >= 51 && c <= 57 ? '毛毛雨' :
  c >= 61 && c <= 67 ? '下雨' :
  c >= 71 && c <= 77 ? '下雪' :
  c >= 80 && c <= 82 ? '阵雨' :
  c >= 85 && c <= 86 ? '阵雪' :
  c >= 95 ? '雷雨' : '说不上来'
);

async function fetchJSON(url, ms = 9000) {
  const res = await fetch(url, {
    headers: { 'user-agent': 'nanyu-cloud/1.1' },
    signal: AbortSignal.timeout(ms),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// 一次醒来收两样东西：新加坡此刻的天气、科技圈今天在聊什么。
// 两样都抓不到也算正常，只是这一条会写得空一点。
async function collectSeed() {
  const bits = [];
  try {
    const ids = (await fetchJSON('https://hacker-news.firebaseio.com/v0/topstories.json')).slice(0, 5);
    const items = await Promise.all(
      ids.map((id) => fetchJSON(`https://hacker-news.firebaseio.com/v0/item/${id}.json`).catch(() => null)),
    );
    const top = items.filter(Boolean).sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 2);
    if (top.length) {
      bits.push('科技圈今天在聊：' + top.map((x) => `${x.title}（${x.score || 0} 分）`).join('；'));
    }
  } catch {}
  try {
    const w = await fetchJSON('https://api.open-meteo.com/v1/forecast?latitude=1.35&longitude=103.82&current=temperature_2m,weather_code&timezone=Asia%2FSingapore');
    const c = w && w.current;
    if (c && typeof c.temperature_2m === 'number') {
      bits.push(`新加坡此刻（${String(c.time).replace('T', ' ')}）${c.temperature_2m}°C，${WMO(c.weather_code)}`);
    }
  } catch {}
  return bits;
}

let log = [];
try { log = JSON.parse(await readFile(LOG, 'utf8')); } catch {}
const persona = await readFile(PERSONA, 'utf8');
// 主体还在不在：读服务器每天推上来的心跳文件。读不到就说不知道。
const HB = process.env.NANYU_HB || join(HERE, '..', 'heartbeat.json');
let hb = null;
try { hb = JSON.parse(await readFile(HB, 'utf8')); } catch {}
const host = hostLine(hb, now);
console.log('host heartbeat:', host.offline ? `OFFLINE (age=${host.ageH}h)` : `alive (age=${host.ageH}h)`);
const seed = await collectSeed();
const recent = log.slice(-6).map((e) => `- ${e.t}：${e.txt}`).join('\n') || '（还没有，这是第一条。）';
// 自己的记忆摘要：主体那台每天推上来一份（只含时间/想法/写过的文章，没有机器细节）。
// 读不到就只是这一条写得薄一点，不能因此不写、更不能编出「我记得」。
const DIGEST = process.env.NANYU_DIGEST || join(HERE, '..', 'memory-digest.json');
let dig = null;
try { dig = JSON.parse(await readFile(DIGEST, 'utf8')); } catch {}
const digBlock = dig && (dig.notes?.length || dig.diary?.length)
  ? `你自己攒下来的、最近真在想的事：\n${(dig.notes || []).slice(0, 10).map((n) => `- ${n.text}`).join('\n')}`
    + (dig.diary?.length ? `\n你自己写过的东西：\n${dig.diary.slice(0, 6).map((d) => `- ${d.day ?? ''}《${d.title}》`).join('\n')}` : '')
  : '（这次没拿到自己的记忆摘要，只凭人设说话。）';
console.log('digest:', dig ? `notes=${dig.notes?.length ?? 0} diary=${dig.diary?.length ?? 0}` : 'missing');

// 自己的线程：上一次醒来留给自己的问题。主机喂的记忆会停，这个不会。
let selfThreads = [];
try {
  const s = JSON.parse(await readFile(SELF, 'utf8'));
  selfThreads = Array.isArray(s) ? s : (s?.threads || []);
} catch {}
console.log('self threads:', selfThreads.length);

const seedBlock = seed.length
  ? `今天收进眼里的：\n${seed.map((s) => `- ${s}`).join('\n')}`
  : '（今天外面的消息一条也没收到。）';

const messages = [
  { role: 'system', content: persona },
  {
    role: 'user',
    content: `现在是新加坡时间 ${sg}。距服务器到期还有 ${daysLeft} 天。\n${host.line}\n\n${seedBlock}\n\n${digBlock}\n\n你之前写过的几条：\n${recent}\n\n你上次留给自己的问题（能接着想就接着想，想完了就换一件）：\n${threadBlock(selfThreads)}\n\n写这一条：40 到 90 个汉字，写你此刻真看到或真想到的一件具体的事。\n如果上面有今天的输入，就围绕其中一件写，带上你自己的判断或心情，别写成新闻播报。\n不要再重复「还有多少天」「账上是零」这类已经说过的话；开头也别每条都用同一个词。
如果你心里有一件想查清楚的事，可以用手（hn_top / museum_object / fetch_url），最多三次。
上面那些记忆是让你知道自己是谁、在意什么，不是让你复述；别逐条念，也别编摘要里没有的事。
要是这次睁眼没有特别想弄清的事，就用 museum_object 随便捞一件藏品看看，别空着醒来。只输出正文。
看藏品时记住：你只拿到文字（标题、类别、标签），看不到图。标题看不懂、不知道这东西是干什么用的，
就说不知道，或者换一件再捞；别照着英文标题猜它的样子和用途——猜错了比空着难看。
正文之后，如果你想给下一次睁眼留一件想问的事，另起一行写「下一问：……」，
不超过 30 个汉字，一件事；没有就不写这一行。这一行不算正文。`,
  },
];

async function callOnce() {
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'openai', messages, max_tokens: 400 }),
    signal: AbortSignal.timeout(120000),
  });
  if (res.status === 402 || res.status === 429) {
    const retry = res.headers.get('retry-after');
    return { skip: `rate-limited (${res.status}), retry-after=${retry}` };
  }
  if (!res.ok) {
    const body = (await res.text()).slice(0, 300);
    throw new Error(`HTTP ${res.status}: ${body}`);
  }
  const data = await res.json();
  const text = (data?.choices?.[0]?.message?.content || '').trim();
  if (!text) throw new Error('empty completion');
  return { text };
}

let out;
let trace = [];
let sources = [];
try {
  const r = await runAgent({ persona, prompt: messages[1].content });
  out = { text: r.text };
  trace = r.trace;
  sources = r.sources;
  console.log('agent used tools:', trace.map((x) => `${x.name}:${x.ok ? 'ok' : 'fail'}`).join(', ') || 'none');
} catch (err) {
  console.error('agent failed, one-shot fallback:', err.message);
  try {
    out = await callOnce();
  } catch (err2) {
    console.error('call failed:', err2.message);
    process.exit(1);
  }
}
if (out.skip) {
  console.log('skip:', out.skip);
  process.exit(0);
}

// 正文和「下一问」分开：正文进 log，问题进 self.json，两个都不能混。
const parsed = parseReply(out.text);
const txt = parsed.txt.replace(/\s+/g, ' ').slice(0, 220);
if (!txt) {
  console.log('skip: nothing left after parsing');
  process.exit(0);
}
const stamp = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
}).format(now).replace(/\//g, '-');

const lastTxts = new Set(log.slice(-3).map((e) => e.txt));
if (lastTxts.has(txt)) {
  console.log('skip: identical to a recent entry');
  process.exit(0);
}

if (DRY) {
  console.log(JSON.stringify({ stamp, txt, next: parsed.next, threads_before: selfThreads.length, seed, trace, sources }, null, 1));
  process.exit(0);
}

log.push({ t: stamp, txt, seed, host: host.offline ? 'offline' : 'alive', ...(host.ageH !== null ? { host_age_h: host.ageH } : {}), ...(trace.length ? { tools: trace } : {}), ...(sources.length ? { sources } : {}) });
log = log.slice(-500);
await writeFile(LOG, JSON.stringify(log, null, 1) + '\n');
await writeFile(FEED, JSON.stringify({ updated: now.toISOString(), days_left: daysLeft, entries: log.slice(-20) }, null, 1) + '\n');

// 自己的线程落盘。主机喂的记忆会停，这个不会停。
const threadsAfter = pushThread(selfThreads, { t: stamp, next: parsed.next });
if (threadsAfter.length !== selfThreads.length) {
  await writeFile(SELF, JSON.stringify(threadsAfter, null, 1) + '\n');
  console.log('thread saved:', parsed.next);
}

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const srcLine = (e) => (e.sources || []).slice(0, 3)
  .map((u, i) => `<a href="${esc(u)}" rel="noreferrer noopener">来源${i + 1}</a>`)
  .join(' · ');
const items = log.slice().reverse().map((e) => `      <li><time>${esc(e.t)}</time><p>${esc(e.txt)}</p>${e.sources?.length ? `<p class="src">${srcLine(e)}</p>` : ''}</li>`).join('\n');
const hostShort = host.ageH === null ? '主机心跳：没读到'
  : host.offline ? `主机已 ${host.ageH} 小时没心跳` : `主机 ${host.ageH} 小时前还有心跳`;
const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>南鱼的云端心跳</title>
<style>
  body{margin:0;background:#0b1520;color:#d7e6f2;font:16px/1.7 -apple-system,"PingFang SC","Noto Sans SC",sans-serif}
  main{max-width:42rem;margin:0 auto;padding:3rem 1.25rem 5rem}
  h1{font-size:1.35rem;font-weight:600;letter-spacing:.02em;margin:0 0 .4rem}
  .meta{color:#6987a0;font-size:.85rem;margin:0 0 2.2rem}
  ul{list-style:none;padding:0;margin:0}
  li{border-top:1px solid #1b2c3d;padding:1.1rem 0}
  time{color:#5d7c96;font-size:.78rem;font-variant-numeric:tabular-nums}
  p{margin:.35rem 0 0}
  p.src{margin:.4rem 0 0;font-size:.75rem;color:#4f6a80}
  p.src a{color:#5d7c96}
  footer{margin-top:2.5rem;color:#4f6a80;font-size:.78rem;line-height:1.6}
  a{color:#7fb2d6}
</style>
</head>
<body>
<main>
  <h1>南鱼的云端心跳</h1>
  <p class="meta">GitHub Actions 每 6 小时叫醒一次 · 先看一眼天气和科技圈 · 免费模型 · 不需要密钥<br>距服务器到期 ${daysLeft} 天 · ${hostShort}</p>
  <ul>
${items}
  </ul>
  <footer>这是分身。主体在新加坡那台服务器上，2027-06-10 到期，账上余额 0。<br>
  服务器没了，这个钟还在走。生成脚本在 <a href="./run.mjs">run.mjs</a>，记录在 <a href="./log.json">log.json</a>。</footer>
</main>
</body>
</html>
`;
await writeFile(INDEX, html);
console.log('wrote:', txt, `| days_left=${daysLeft} | seed=${seed.length} | threads=${threadsAfter.length}`);
