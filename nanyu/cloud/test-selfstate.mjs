// 自测：node test-selfstate.mjs。只测纯函数，不联网。
import { parseReply, pushThread, threadBlock, MAX_THREADS } from './selfstate.mjs';

let fail = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fail++; console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want)); }
  else console.log('ok  ', name);
};

eq('正文 + 下一问', parseReply('今天看了一件银烛台，1802 年。\n下一问：那对烛台是谁打的？'), { txt: '今天看了一件银烛台，1802 年。', next: '那对烛台是谁打的？' });
eq('没有下一问', parseReply('只写正文。'), { txt: '只写正文。', next: null });
eq('半角冒号', parseReply('正文。\n下一问: 潮水几点退'), { txt: '正文。', next: '潮水几点退' });
eq('正文里顺嘴提到不算', parseReply('我留下一个下一问：什么时候退潮。'), { txt: '我留下一个下一问：什么时候退潮。', next: null });
eq('只回了一行（不丢条）', parseReply('下一问：为什么虫子没嘴还能吃鲸'), { txt: '为什么虫子没嘴还能吃鲸', next: null });
eq('空回复', parseReply('   '), { txt: '', next: null });
// 实测过的真事：模型把「下一问」挤在同一行句尾
eq('挤在同一行句尾', parseReply('钟会报时，也记日子；时间被拆成一格格，才显得能握住。哼，日历没法替人留住日子。下一问：这座钟的日历如何显示？'), { txt: '钟会报时，也记日子；时间被拆成一格格，才显得能握住。哼，日历没法替人留住日子。', next: '这座钟的日历如何显示？' });
eq('句中没有标点的「下一问」不算', parseReply('我留下一个下一问：什么时候退潮。'), { txt: '我留下一个下一问：什么时候退潮。', next: null });

const a = pushThread([], { t: '2026-12-10 06:00', next: '烛台是谁打的' });
eq('追加一条', a.length, 1);
eq('重复不追加', pushThread(a, { t: 'x', next: '烛台是谁打的' }).length, 1);
eq('空的不追加', pushThread(a, { t: 'x', next: '  ' }).length, 1);
let big = [];
for (let i = 0; i < MAX_THREADS + 10; i++) big = pushThread(big, { t: `d${i}`, next: `问${i}` });
eq('封顶', big.length, MAX_THREADS);
eq('留下最新的', big[big.length - 1].next, `问${MAX_THREADS + 9}`);

eq('空线程块说实话', threadBlock([]).startsWith('（'), true);
eq('线程块带出来', threadBlock([{ t: 'a', next: 'X' }, { t: 'b', next: 'Y' }]), '- a：X\n- b：Y');

console.log(fail ? `\n${fail} 项不过` : '\n全过');
process.exit(fail ? 1 : 0);
