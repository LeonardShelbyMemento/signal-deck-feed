'use strict';
// The engine: pulls prices, evaluates every enabled setup on every symbol, and (if allowed)
// places paper orders in the last minutes before the close.
const EventEmitter = require('events');
const { fetchDaily } = require('./data/yahoo');
const { backtest } = require('./backtest');

class Engine extends EventEmitter {
  constructor({ setups, broker, settings, fetcher = fetchDaily, log = console }) {
    super();
    this.setups = setups;
    this.broker = broker;
    this.settings = settings; // JsonStore
    this.fetcher = fetcher;
    this.log = log;
    this.snapshot = { cards: [], session: null, updatedAt: null, errors: [] };
    this.events = [];
    this.timer = null;
    this.busy = false;
  }

  setupConfig(s) {
    const c = this.settings.data.setups[s.id] || {};
    return { enabled: c.enabled ?? s.enabledByDefault, autoTrade: c.autoTrade ?? true, symbols: c.symbols ?? s.defaultSymbols };
  }

  start() {
    const tick = async () => {
      await this.refresh().catch(e => this.log.error(e));
      this.timer = setTimeout(tick, this.nextDelay());
    };
    tick();
  }
  stop() { clearTimeout(this.timer); }

  nextDelay() {
    const s = this.snapshot.session;
    if (s && s.isOpen) return s.minutesToClose <= 20 ? 20_000 : 60_000;
    return 10 * 60_000;
  }

  async loadBars(symbols) {
    const out = {}, errors = [];
    await Promise.all([...symbols].map(async sym => {
      try { out[sym] = await this.fetcher(sym, { years: 3 }); }
      catch (e) { errors.push(`${sym}: ${e.message}`); }
    }));
    return { data: out, errors };
  }

  async refresh() {
    if (this.busy) return this.snapshot;
    this.busy = true;
    try {
      const active = this.setups.filter(s => this.setupConfig(s).enabled);
      const syms = new Set();
      for (const s of active) { this.setupConfig(s).symbols.forEach(x => syms.add(x)); (s.extraSymbols || []).forEach(x => syms.add(x)); }
      const { data, errors } = await this.loadBars(syms);
      const session = Object.values(data).find(d => d.session && d.symbol && !d.symbol.startsWith('^'))?.session || null;
      const cards = [];
      for (const s of active) {
        const cfg = this.setupConfig(s);
        const extra = Object.fromEntries((s.extraSymbols || []).map(x => [x, data[x]?.bars]));
        for (const sym of cfg.symbols) {
          const d = data[sym];
          if (!d) continue;
          cards.push(this.evaluate(s, cfg, d, extra, session));
        }
      }
      const prev = new Map(this.snapshot.cards.map(c => [c.key, c.state]));
      this.snapshot = { cards, session, updatedAt: Date.now(), errors };
      for (const c of cards) {
        if (prev.size && prev.get(c.key) !== c.state && (c.state === 'signal' || c.state === 'exit')) {
          this.emit('alert', { title: `${c.symbol} ${c.state === 'signal' ? 'BUY signal' : 'EXIT'} · ${c.setupName}`, body: c.note });
        }
      }
      await this.autoTrade();
      this.emit('update', this.view());
      return this.snapshot;
    } finally { this.busy = false; }
  }

  evaluate(setup, cfg, d, extra, session) {
    const bars = d.bars;
    const ctx = setup.prepare(bars, extra);
    const i = bars.length - 1, last = bars[i];
    const pos = this.broker.position(setup.id, d.symbol);
    let state, desc;
    if (pos) {
      const e = bars.findIndex(b => b.date === pos.entryDate);
      pos.barsHeld = e >= 0 ? i - e : 0;
      desc = setup.describe(ctx, i, pos);
      const reason = e >= 0 && e < i ? setup.exit(ctx, i, e) : null;
      state = reason ? 'exit' : 'in-trade';
      if (reason) desc.note = `Exit: ${reason}. ` + desc.note;
      desc.exitReason = reason;
    } else {
      desc = setup.describe(ctx, i, null);
      state = desc.state;
    }
    const prevClose = bars[i - 1]?.rawClose;
    return {
      key: `${setup.id}:${d.symbol}`, setupId: setup.id, setupName: setup.name, symbol: d.symbol,
      state, grade: desc.grade || null, note: desc.note, metrics: desc.metrics, levels: desc.levels,
      exitReason: desc.exitReason || null,
      price: last.rawClose, change: prevClose ? (last.rawClose / prevClose - 1) * 100 : null,
      date: last.date, partial: !!last.partial, autoTrade: cfg.autoTrade,
      position: pos ? { ...pos, price: last.rawClose, pnl: (last.rawClose - pos.entryPrice) * pos.qty, ret: (last.rawClose / pos.entryPrice - 1) * 100 } : null,
      research: setup.research?.bySymbol?.[d.symbol] || null,
      spark: bars.slice(-60).map(b => b.rawClose),
    };
  }

  inTradeWindow(session) {
    const w = this.settings.data.tradeWindowMinutes;
    return session && session.isOpen && session.minutesToClose <= w && session.minutesToClose >= 1;
  }

  async autoTrade() {
    const st = this.settings.data;
    if (!st.autoTrade || !this.inTradeWindow(this.snapshot.session)) return;
    for (const c of this.snapshot.cards) {
      if (!c.autoTrade || !c.partial) continue;
      try {
        if (c.state === 'exit') this.sell(c, `Auto: ${c.exitReason}`);
        else if (c.state === 'signal') this.buy(c, 'Auto');
      } catch (e) { this.note(`Order failed for ${c.symbol}: ${e.message}`); }
    }
  }

  buy(card, how = 'Manual') {
    const dollars = this.settings.data.tradeDollars * (card.grade === 'A+' ? this.settings.data.aPlusSizeMultiplier : 1);
    const pos = this.broker.buy({ setupId: card.setupId, symbol: card.symbol, price: card.price, dollars, date: card.date, note: card.grade ? `Grade ${card.grade}` : '' });
    card.state = 'in-trade'; card.position = { ...pos, price: card.price, pnl: 0, ret: 0 };
    this.note(`${how} paper BUY ${pos.qty} ${card.symbol} @ ${card.price.toFixed(2)} (${card.setupName})`);
    this.emit('alert', { title: `Paper BUY ${card.symbol}`, body: `${pos.qty} @ ${card.price.toFixed(2)} · ${card.setupName}` });
  }

  sell(card, reason = 'Manual') {
    const t = this.broker.sell({ setupId: card.setupId, symbol: card.symbol, price: card.price, date: card.date, reason });
    card.state = 'idle'; card.position = null;
    this.note(`${reason}: paper SELL ${t.qty} ${card.symbol} @ ${card.price.toFixed(2)}, ${t.ret >= 0 ? '+' : ''}${t.ret.toFixed(2)}%`);
    this.emit('alert', { title: `Paper SELL ${card.symbol}`, body: `${t.ret >= 0 ? '+' : ''}${t.ret.toFixed(2)}% · ${reason}` });
  }

  note(text) {
    this.events.unshift({ at: Date.now(), text });
    this.events = this.events.slice(0, 200);
    this.log.info?.(text);
  }

  /** Manual actions from the UI. */
  manual(action, key) {
    const c = this.snapshot.cards.find(x => x.key === key);
    if (!c) throw new Error('Unknown setup/symbol');
    if (action === 'buy') this.buy(c);
    else if (action === 'sell') this.sell(c, 'Manual close');
    this.emit('update', this.view());
    this.refresh().catch(e => this.log.error(e)); // re-describe cards with the new position
  }

  view() {
    const prices = Object.fromEntries(this.snapshot.cards.map(c => [c.symbol, c.price]));
    return {
      ...this.snapshot,
      account: this.broker.account(prices),
      positions: this.broker.positions(),
      trades: this.broker.trades().slice(0, 100),
      events: this.events.slice(0, 50),
      settings: this.settings.data,
      setups: this.setups.map(s => ({ id: s.id, name: s.name, summary: s.summary, rules: s.rules, research: s.research, ...this.setupConfig(s) })),
      inTradeWindow: !!this.inTradeWindow(this.snapshot.session),
    };
  }

  async runBacktest(setupId, symbol, from = '2010-01-01') {
    const s = this.setups.find(x => x.id === setupId);
    const d = await this.fetcher(symbol, { years: 'max' });
    const extra = {};
    for (const x of s.extraSymbols || []) extra[x] = (await this.fetcher(x, { years: 'max' })).bars;
    const bars = d.bars.filter(b => !b.partial);
    const r = backtest(s, bars, { from, extra });
    return { setupId, symbol, from, stats: r.stats, trades: r.trades.slice(-40).reverse() };
  }
}

module.exports = { Engine };
