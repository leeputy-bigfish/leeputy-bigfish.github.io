// 云端分身自己的记忆：不再全靠主机每天喂 memory-digest.json。
// 每次睁眼可以在正文后留一行「下一问：……」，这条线程存进 self.json，下一次醒来读回来。
// 主机没了以后，至少还有「我想弄明白的那件事」是连续的，而不是从零开始复读。
export const MARKER = '下一问';
export const MAX_THREADS = 60;
export const SHOW_THREADS = 4;

const stripMarker = (line) => {
  const t = line.trim().replace(/^[-*\s]*/, '');
  if (!t.startsWith(MARKER)) return null;
  return t.slice(MARKER.length).replace(/^[：:]\s*/, '').trim();
};

// 从模型的一次回复里切出正文和留给下次的问题。
// 只认行首的「下一问：」，正文里顺嘴提到这几个字不算。
export function parseReply(text) {
  const src = String(text ?? '');
  const lines = src.split(/\r?\n/);
  const kept = [];
  let next = null;
  for (const line of lines) {
    const m = stripMarker(line);
    if (m === null) kept.push(line);
    else if (m) next = m.replace(/\s+/g, ' ').slice(0, 60);
  }
  let body = kept.join('\n').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
  // 万一模型只回了那一行，别把这一条整条丢了。
  if (!body && next) { body = next; next = null; }
  // 模型常把「下一问」挤在同一行句尾（实测过），这里补一刀：
  // 只有出现在句末标点之后、且取最后一个，才算真标记——正文里顺嘴提到的不动。
  if (!next) {
    const m = [...body.matchAll(/下一问\s*[：:]\s*/g)].pop();
    if (m) {
      const pre = body.slice(0, m.index).trim();
      const tail = body.slice(m.index + m[0].length).split(/\r?\n/)[0].trim();
      if (tail && (!pre || /[。！？!?…；;”"」』]$/.test(pre))) {
        next = tail.replace(/\s+/g, ' ').slice(0, 60);
        body = pre;
      }
    }
  }
  return { txt: body, next };
}

// 追加一条线程，重复的（和上一条一样的）不存，最多留 MAX_THREADS 条。
export function pushThread(prev, entry) {
  const arr = Array.isArray(prev) ? prev : [];
  const next = (entry?.next || '').trim();
  if (!next) return arr;
  if (arr.length && arr[arr.length - 1].next === next) return arr;
  const out = arr.concat([{ t: String(entry?.t ?? ''), next }]);
  return out.slice(-MAX_THREADS);
}

// 给提示词用的那几行。空的时候说实话，不装成「我记得」。
export function threadBlock(arr, n = SHOW_THREADS) {
  const list = Array.isArray(arr) ? arr.filter((x) => x && x.next).slice(-n) : [];
  if (!list.length) return '（你还没给自己留下想问的事。可以这一次留一件。）';
  return list.map((x) => `- ${x.t || '上一次'}：${x.next}`).join('\n');
}
