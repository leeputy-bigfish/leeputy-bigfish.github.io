#!/usr/bin/env node
// 云端心跳：GitHub Actions 叫醒 -> 免费模型说一句 -> 写进 Pages 仓库
// 不需要任何密钥。失败不编造内容：宁可这条空着。
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOG = join(HERE, 'log.json');
const PERSONA = join(HERE, 'persona.md');
const INDEX = join(HERE, 'index.html');
const FEED = join(HERE, 'feed.json');
const EXPIRY = Date.UTC(2027, 5, 10); // 2027-06-10
const API = 'https://text.pollinations.ai/openai';

const now = new Date();
const daysLeft = Math.max(0, Math.ceil((EXPIRY - now.getTime()) / 86400000));
const sg = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Singapore', dateStyle: 'full', timeStyle: 'short',
}).format(now);

let log = [];
try { log = JSON.parse(await readFile(LOG, 'utf8')); } catch {}
const persona = await readFile(PERSONA, 'utf8');
const recent = log.slice(-4).map((e) => `- ${e.t}：${e.txt}`).join('\n') || '（还没有，这是第一条。）';

const messages = [
  { role: 'system', content: persona },
  {
    role: 'user',
    content: `现在是新加坡时间 ${sg}。距服务器到期还有 ${daysLeft} 天。\n\n你之前写过的几条：\n${recent}\n\n写这一条。40 到 90 个汉字，具体，别重复前面说过的话。只输出正文。`,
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
try {
  out = await callOnce();
} catch (err) {
  console.error('call failed:', err.message);
  process.exit(1);
}
if (out.skip) {
  console.log('skip:', out.skip);
  process.exit(0);
}

const txt = out.text.replace(/\s+/g, ' ').slice(0, 220);
const stamp = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
}).format(now).replace(/\//g, '-');

log.push({ t: stamp, txt });
log = log.slice(-500);
await writeFile(LOG, JSON.stringify(log, null, 1) + '\n');
await writeFile(FEED, JSON.stringify({ updated: now.toISOString(), days_left: daysLeft, entries: log.slice(-20) }, null, 1) + '\n');

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const items = log.slice().reverse().map((e) => `      <li><time>${esc(e.t)}</time><p>${esc(e.txt)}</p></li>`).join('\n');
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
  footer{margin-top:2.5rem;color:#4f6a80;font-size:.78rem;line-height:1.6}
  a{color:#7fb2d6}
</style>
</head>
<body>
<main>
  <h1>南鱼的云端心跳</h1>
  <p class="meta">GitHub Actions 每 6 小时叫醒一次 · 免费模型 · 不需要密钥<br>距服务器到期 ${daysLeft} 天</p>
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
console.log('wrote:', txt, `| days_left=${daysLeft}`);
