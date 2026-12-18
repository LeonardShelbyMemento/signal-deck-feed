'use strict';
// Paper broker: a simulated account saved to disk. Fills at the price it is given.
const { JsonStore } = require('../store');

class PaperBroker {
  constructor(file, { startingCash = 100000 } = {}) {
    this.kind = 'paper';
    this.store = new JsonStore(file, { startingCash, cash: startingCash, positions: {}, trades: [] });
  }
  get data() { return this.store.data; }
  key(setupId, symbol) { return `${setupId}:${symbol}`; }
  position(setupId, symbol) { return this.data.positions[this.key(setupId, symbol)] || null; }
  positions() { return Object.values(this.data.positions); }
  trades() { return this.data.trades; }

  account(prices = {}) {
    let value = 0;
    for (const p of this.positions()) value += p.qty * (prices[p.symbol] ?? p.entryPrice);
    const equity = this.data.cash + value;
    const closed = this.data.trades.reduce((s, t) => s + t.pnl, 0);
    return { kind: 'paper', startingCash: this.data.startingCash, cash: this.data.cash, positionsValue: value, equity, realizedPnl: closed };
  }

  buy({ setupId, symbol, price, dollars, date, note }) {
    if (this.position(setupId, symbol)) throw new Error(`Already holding ${symbol} for ${setupId}`);
    const qty = Math.floor(Math.min(dollars, this.data.cash) / price);
    if (qty < 1) throw new Error('Not enough paper cash');
    this.data.cash -= qty * price;
    const pos = { setupId, symbol, qty, entryPrice: price, entryDate: date, openedAt: new Date().toISOString(), note: note || '' };
    this.data.positions[this.key(setupId, symbol)] = pos;
    this.store.save();
    return pos;
  }

  sell({ setupId, symbol, price, date, reason }) {
    const k = this.key(setupId, symbol), p = this.data.positions[k];
    if (!p) throw new Error(`No ${symbol} position for ${setupId}`);
    this.data.cash += p.qty * price;
    const trade = { ...p, exitPrice: price, exitDate: date, closedAt: new Date().toISOString(), reason: reason || 'manual',
      pnl: (price - p.entryPrice) * p.qty, ret: (price / p.entryPrice - 1) * 100 };
    this.data.trades.unshift(trade);
    delete this.data.positions[k];
    this.store.save();
    return trade;
  }

  reset(startingCash = this.data.startingCash) {
    this.store.data = { startingCash, cash: startingCash, positions: {}, trades: [] };
    this.store.save();
  }
}

module.exports = { PaperBroker };
