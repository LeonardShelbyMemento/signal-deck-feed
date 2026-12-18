'use strict';
// Registry of trading setups. Add new ones here.
const setups = [
  require('./rsi2-pullback'),
  require('./turn-of-month'),
];
const byId = Object.fromEntries(setups.map(s => [s.id, s]));
module.exports = { setups, byId };
