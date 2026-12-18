'use strict';
// Copy this file to add a setup (files starting with "_" are ignored).
// extraSymbols: ['^VIX'] gives prepare() those bars in `extra`.
// Then add it to the list in ./index.js. Every setup gets live status,
// paper/auto trading and a backtest from the same five functions.
const { sma } = require('../indicators');

module.exports = {
  id: 'my-setup',                  // unique, used in saved positions
  name: 'My setup',
  summary: 'One line a person can read.',
  rules: ['Entry: ...', 'Exit: ...'],
  research: null,                  // { symbol, period, trades, winRate, avgTrade, profitFactor, maxDrawdown, note, link }
  defaultSymbols: ['SPY'],
  enabledByDefault: false,
  params: {},
  prepare(bars, extra) { const c = bars.map(b => b.c); return { c, s: sma(c, 20) }; },
  entry(ctx, i) { return false; },          // open at the close of bar i?
  exit(ctx, i, e) { return null; },         // reason string to close at bar i, else null
  describe(ctx, i, position) {              // state: signal | watch | idle | off
    return { state: 'idle', metrics: [], levels: [], note: '' };
  },
};
