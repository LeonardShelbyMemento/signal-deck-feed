#!/usr/bin/env node
'use strict';
// Usage: node scripts/backtest.js [setupId|all] [SYMBOL ...] [--from 2010-01-01]
const { setups } = require('../src/core/setups');
const { fetchDaily } = require('../src/core/data/yahoo');
const { backtest, stats } = require('../src/core/backtest');

(async () => {
  const args = process.argv.slice(2);
  const fi = args.indexOf('--from'); const from = fi >= 0 ? args.splice(fi, 2)[1] : '2010-01-01';
  const which = args[0] && args[0] !== 'all' ? setups.filter(s => s.id === args[0]) : setups;
  const cache = {};
  const get = async s => (cache[s] ??= (await fetchDaily(s, { years: 'max' })).bars.filter(b => !b.partial));
  for (const s of which) {
    const syms = args.length > 1 ? args.slice(1) : s.defaultSymbols;
    const extra = {}; for (const x of s.extraSymbols || []) extra[x] = await get(x);
    for (const sym of syms) {
      const r = backtest(s, await get(sym), { from, extra });
      const f = st => st.n ? `${st.n} trades, ${st.winRate.toFixed(0)}% win, ${st.avgTrade >= 0 ? '+' : ''}${st.avgTrade.toFixed(2)}%/trade, PF ${st.profitFactor.toFixed(2)}, maxDD ${st.maxDrawdown.toFixed(1)}%` : 'no trades';
      console.log(`${s.id.padEnd(16)} ${sym.padEnd(5)} since ${from}: ${f(r.stats)}`);
      if (s.grade) for (const g of ['A+', 'A']) console.log(`${''.padEnd(23)}${g.padEnd(3)} ${f(stats(r.trades.filter(t => t.grade === g)))}`);
    }
  }
})().catch(e => { console.error(e.message); process.exit(1); });
