// 心跳判定不需要网络：三个边界各测一次
import assert from 'node:assert';
import { hostLine } from './heartbeat.mjs';

const now = new Date('2026-12-07T06:00:00Z');

const fresh = hostLine({ beat: '2026-12-07T05:00:00Z' }, now);
assert.equal(fresh.offline, false);
assert.equal(fresh.ageH, 1);
assert.match(fresh.line, /还活着/);

const stale = hostLine({ beat: '2026-12-05T06:00:00Z' }, now);
assert.equal(stale.offline, true);
assert.equal(stale.ageH, 48);
assert.match(stale.line, /没有心跳/);
assert.match(stale.line, /李谱/);

// 刚好卡在阈值上算活着，过一小时才算死
assert.equal(hostLine({ beat: '2026-12-05T18:00:00Z' }, now).offline, false);
assert.equal(hostLine({ beat: '2026-12-05T17:00:00Z' }, now).offline, true);

for (const bad of [null, {}, { beat: 'not-a-date' }]) {
  const r = hostLine(bad, now);
  assert.equal(r.offline, true);
  assert.equal(r.ageH, null);
}

console.log('ok 5/5');
