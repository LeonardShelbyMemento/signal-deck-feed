'use strict';
const { tradingDaysOfMonth, addMonths } = require('../calendar');

// Turn of month: money flows in around month end. Less selective than the pullback,
// but the most stable edge across eras (also positive on the S&P 1972-1992).

const P = { holdDays: 4 }; // 2nd-to-last trading day close -> 3rd trading day of next month close

module.exports = {
  id: 'turn-of-month',
  name: 'Turn of month',
  summary: 'Hold the index over the last two and first three trading days of each month.',
  rules: [
    'Entry: buy at the close of the 2nd-to-last trading day of the month',
    'Exit: sell at the close of the 3rd trading day of the next month',
    'Long only, once a month',
  ],
  research: {
    symbol: 'SPY', period: '2010-2026 (out of sample)', trades: 204, winRate: 58,
    avgTrade: 0.28, profitFactor: 1.5, maxDrawdown: null,
    note: 'Lower win rate than the pullback, but positive in every era tested.',
    link: 'https://claude.ai/artifact/Y3142vvRHgEkk4jDyLubjA',
    bySymbol: {
      SPY: '204 trades, 58% win, +0.28%/trade, PF 1.5',
      QQQ: '204 trades, 59% win, +0.41%/trade, PF 1.6',
    },
  },
  defaultSymbols: ['SPY', 'QQQ'],
  enabledByDefault: true,
  params: P,

  prepare(bars) {
    // Trading days left in the month after each bar. Uses the data where the next month is
    // present (history, including unscheduled closures) and the NYSE calendar at the live edge.
    const n = bars.length, left = new Array(n).fill(NaN);
    const month = b => b.date.slice(0, 7);
    let lastMonthEnd = -1;
    for (let i = n - 1; i >= 0; i--) {
      if (i + 1 < n && month(bars[i + 1]) !== month(bars[i])) lastMonthEnd = i;
      if (lastMonthEnd >= 0 && month(bars[lastMonthEnd]) === month(bars[i])) left[i] = lastMonthEnd - i;
      else {
        const [y, m] = bars[i].date.split('-').map(Number);
        left[i] = tradingDaysOfMonth(y, m).filter(d => d > bars[i].date).length;
      }
    }
    return { c: bars.map(b => b.c), left, dates: bars.map(b => b.date) };
  },

  entry(ctx, i) { return ctx.left[i] === 1; },

  exit(ctx, i, e) { return i - e >= P.holdDays ? '3rd trading day of the month' : null; },

  describe(ctx, i, position) {
    const today = ctx.dates[i];
    const [y, m] = today.split('-').map(Number);
    const days = tradingDaysOfMonth(y, m);
    const [ny, nm] = addMonths(y, m, 1);
    const next = tradingDaysOfMonth(ny, nm);
    const entryDay = days[days.length - 2], exitDay = next[2];
    const levels = [];
    const metrics = [{ label: 'Trading days left', value: String(ctx.left[i]) }];
    if (position) {
      const exitOn = today.slice(0, 7) === position.entryDate.slice(0, 7) ? exitDay : days[2];
      return { metrics, levels, note: `Holding since the close on ${position.entryDate}. Sell at the close on ${exitOn}.` };
    }
    if (ctx.left[i] === 1) return { state: 'signal', metrics, levels, note: `Today is the entry day. Buy near the close, sell at the close on ${exitDay}.` };
    if (ctx.left[i] <= 3 && ctx.left[i] > 1) return { state: 'watch', metrics, levels, note: `Entry at the close on ${entryDay}.` };
    const upcoming = today < entryDay ? entryDay : (() => { const d = tradingDaysOfMonth(ny, nm); return d[d.length - 2]; })();
    return { state: 'idle', metrics, levels, note: `Next entry: close on ${upcoming}.` };
  },
};
