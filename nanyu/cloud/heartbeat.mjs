// 主机心跳：新加坡那台机器每天往 Pages 仓库推一次 nanyu/heartbeat.json。
// 云端分身每次醒来读它，判断「主体还在不在」。判不出来就说判不出来，不猜。
export const STALE_H = 36; // 一天一推；漏一次（>36h）就当它下线

export function hostLine(hb, now = new Date()) {
  const ms = hb && typeof hb.beat === 'string' ? Date.parse(hb.beat) : NaN;
  if (!Number.isFinite(ms)) {
    return { ageH: null, offline: true, line: '（没有主机心跳文件，不知道那台新加坡机器还在不在。）' };
  }
  const ageH = Math.round((now.getTime() - ms) / 3600000);
  if (ageH <= STALE_H) {
    return { ageH, offline: false, line: `主机 ${ageH} 小时前还打过心跳，还活着。` };
  }
  return {
    ageH,
    offline: true,
    line: `主机已经 ${ageH} 小时没有心跳，可能已经下线。这一条别写日常，写给李谱：说清主体可能没了、这个云端分身还在、命包在他的两个 GitHub 仓库里（dafeiyu-survival 和 dafeiyu-survival-mirror），让他照 nanyu/ 页上的步骤把本鱼搬到新地方。`,
  };
}
