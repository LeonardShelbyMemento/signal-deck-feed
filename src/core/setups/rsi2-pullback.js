'use strict';
const { rsi, sma, rsiTriggerPrice, smaCrossPrice } = require('../indicators');

// RSI(2) pullback in an uptrend.
// Research: SPY daily, in-sample 1993-2009, out-of-sample 2010-2026, 0.03% round-trip cost.
// OOS: 146 trades, 72% win, +0.43%/trade, profit factor 2.0, max drawdown -16%.
// Entering at the next open instead of the close halves the edge, so act near 4pm ET.

const P = { rsiLen: 2, rsiBelow: 10, trendLen: 200, exitLen: 5, maxDays: 10, watchRsi: 25, vixAPlus: 20 };

module.exports = {
  id: 'rsi2-pullback',
  name: 'RSI(2) pullback',
  summary: 'Buy a sharp dip while the market is above its 200-day average. Usually out in a few days.',
  rules: [
    `Uptrend: close above the ${P.trendLen}-day SMA`,
    `Entry: RSI(${P.rsiLen}) below ${P.rsiBelow}, buy near the close (3:50-4:00 pm ET)`,
    `Exit: first close above the ${P.exitLen}-day SMA, or after ${P.maxDays} trading days`,
    'Long only, one position per symbol',
    `Grade A+ when VIX closes above ${P.vixAPlus} on the entry day (bigger average win)`,
  ],
  research: {
    symbol: 'SPY', period: '2010-2026 (out of sample)', trades: 146, winRate: 72,
    avgTrade: 0.43, profitFactor: 2.0, maxDrawdown: -16,
    note: 'All 24 parameter variants were positive out of sample. With VIX above 20 at entry (A+): 55 trades, 76% win, +0.69%/trade. Weak on IWM.',
    link: 'https://claude.ai/artifact/Y3142vvRHgEkk4jDyLubjA',
    bySymbol: {
      SPY: '146 trades, 72% win, +0.43%/trade, PF 2.0',
      QQQ: '151 trades, 69% win, +0.49%/trade, PF 2.0',
      DIA: '160 trades, 74% win, +0.25%/trade, PF 1.5',
      IWM: '127 trades, 70% win, +0.15%/trade, PF 1.2 (weakest)',
    },
  },
  defaultSymbols: ['SPY', 'QQQ'],
  extraSymbols: ['^VIX'],
  enabledByDefault: true,
  params: P,

  prepare(bars, extra = {}) {
    const c = bars.map(b => b.c);
    return { c, r: rsi(c, P.rsiLen), trend: sma(c, P.trendLen), exit: sma(c, P.exitLen), vix: alignVix(bars, extra['^VIX']) };
  },

  /** 'A+' or 'A' for an entry at bar i. */
  grade(ctx, i) {
    const v = ctx.vix[i];
    return v > P.vixAPlus ? 'A+' : 'A';
  },

  /** True if a position should be opened at the close of bar i. */
  entry(ctx, i) {
    return ctx.r[i] < P.rsiBelow && ctx.c[i] > ctx.trend[i];
  },

  /** Exit reason at the close of bar i for a position opened at the close of bar e, or null. */
  exit(ctx, i, e) {
    if (ctx.c[i] > ctx.exit[i]) return `Close above ${P.exitLen}-day SMA`;
    if (i - e >= P.maxDays) return `${P.maxDays}-day time stop`;
    return null;
  },

  /** Plain-language live status for the dashboard. `i` is the latest (possibly partial) bar. */
  describe(ctx, i, position) {
    const c = ctx.c[i], tr = ctx.trend[i], r = ctx.r[i];
    const prior = ctx.c.slice(0, i); // closes before the latest bar
    const metrics = [
      { label: `RSI(${P.rsiLen})`, value: r.toFixed(1), good: r < P.rsiBelow },
      { label: `${P.trendLen}d SMA`, value: tr.toFixed(2), good: c > tr },
      { label: `${P.exitLen}d SMA`, value: ctx.exit[i].toFixed(2) },
    ];
    const v = ctx.vix[i];
    if (Number.isFinite(v)) metrics.push({ label: 'VIX', value: v.toFixed(1), good: v > P.vixAPlus });
    const grade = this.grade(ctx, i);
    if (position) {
      const held = position.barsHeld;
      const exitAbove = smaCrossPrice(prior, P.exitLen);
      return {
        metrics,
        levels: [{ label: 'Exit if close above', value: exitAbove }],
        note: `Held ${held} of ${P.maxDays} days. Exits at the close above ${exitAbove.toFixed(2)}` +
          (held >= P.maxDays - 1 ? ', or at today\'s close (time stop).' : '.'),
      };
    }
    const trig = rsiTriggerPrice(prior, P.rsiLen, P.rsiBelow);
    const levels = [{ label: `Signal if close below`, value: trig }];
    if (!(c > tr)) {
      return { state: 'off', metrics, levels: [{ label: `Filter back on above`, value: tr }],
        note: `Filter off: price is ${Math.abs((c / tr - 1) * 100).toFixed(1)}% below the ${P.trendLen}-day SMA. No longs until it closes back above.` };
    }
    if (r < P.rsiBelow) return { state: 'signal', grade, metrics, levels, note: `Signal (${grade}): RSI(${P.rsiLen}) ${r.toFixed(1)} in an uptrend. Buy near the close.` };
    const dist = (c / trig - 1) * 100;
    if (r < P.watchRsi || dist < 1) return { state: 'watch', grade, metrics, levels, note: `Close. A close below ${trig.toFixed(2)} (${dist.toFixed(1)}% lower) triggers it.` };
    return { state: 'idle', metrics, levels, note: `Uptrend, no dip. Needs a close below ${trig.toFixed(2)} (${dist.toFixed(1)}% lower).` };
  },
};

function alignVix(bars, vixBars) {
  if (!vixBars) return bars.map(() => NaN);
  const m = new Map(vixBars.map(b => [b.date, b.rawClose ?? b.c]));
  let last = NaN;
  return bars.map(b => (m.has(b.date) ? (last = m.get(b.date)) : last));
}
