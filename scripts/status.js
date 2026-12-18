#!/usr/bin/env node
'use strict';
// Prints the live deck once, without the desktop app. Usage: node scripts/status.js
const { setups } = require('../src/core/setups');
const { Engine } = require('../src/core/engine');

const settings = { data: { setups: {}, autoTrade: false, tradeWindowMinutes: 10, tradeDollars: 10000, aPlusSizeMultiplier: 1 } };
const broker = { position: () => null, positions: () => [], trades: () => [], account: () => ({}) };
const engine = new Engine({ setups, broker, settings, log: { info() {}, error: console.error } });
engine.refresh().then(s => {
  const sess = s.session;
  console.log(sess ? (sess.isOpen ? `Market open, ${sess.minutesToClose} min to close` : 'Market closed') : 'Session unknown');
  for (const c of s.cards) {
    console.log(`${c.setupName.padEnd(18)} ${c.symbol.padEnd(5)} ${c.price.toFixed(2).padStart(9)} ${c.state.toUpperCase().padEnd(9)} ${c.grade || '  '} ${c.note}`);
    console.log(`${''.padEnd(25)}${c.metrics.map(m => `${m.label} ${m.value}`).join(' · ')}`);
  }
  if (s.errors.length) console.log('Errors:', s.errors.join('; '));
});
