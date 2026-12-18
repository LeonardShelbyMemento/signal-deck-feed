'use strict';
// Generic close-to-close backtest for any setup. Same loop as the Python research (rules.py sim).

function backtest(setup, bars, { cost = 0.0003, from = null, to = null, extra = {} } = {}) {
  const ctx = setup.prepare(bars, extra);
  const n = bars.length, trades = [];
  let i = 0;
  while (i < n - 1) {
    if (setup.entry(ctx, i)) {
      let j = i + 1, reason = null;
      while (j < n - 1 && !(reason = setup.exit(ctx, j, i))) j++;
      if (!reason) reason = 'open at end of data';
      trades.push({
        entryDate: bars[i].date, exitDate: bars[j].date,
        entry: bars[i].c, exit: bars[j].c,
        ret: bars[j].c / bars[i].c - 1 - cost, days: j - i, reason,
        grade: setup.grade ? setup.grade(ctx, i) : null,
      });
      i = j;
    } else i++;
  }
  const t = trades.filter(x => (!from || x.entryDate >= from) && (!to || x.entryDate < to));
  return { trades: t, stats: stats(t) };
}

function stats(t) {
  if (!t.length) return { n: 0 };
  let eq = 1, peak = 1, dd = 0, w = 0, l = 0;
  const curve = [];
  for (const x of t) {
    eq *= 1 + x.ret; peak = Math.max(peak, eq); dd = Math.min(dd, eq / peak - 1);
    if (x.ret > 0) w += x.ret; else l -= x.ret;
    curve.push({ date: x.exitDate, equity: eq });
  }
  return {
    n: t.length,
    winRate: (t.filter(x => x.ret > 0).length / t.length) * 100,
    avgTrade: (t.reduce((s, x) => s + x.ret, 0) / t.length) * 100,
    profitFactor: l > 0 ? w / l : Infinity,
    totalReturn: (eq - 1) * 100,
    maxDrawdown: dd * 100,
    avgDays: t.reduce((s, x) => s + x.days, 0) / t.length,
    curve,
  };
}

module.exports = { backtest, stats };
