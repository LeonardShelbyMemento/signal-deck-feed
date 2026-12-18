'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { rsi, sma, rsiTriggerPrice, smaCrossPrice } = require('../src/core/indicators');
const { holidays, tradingDaysOfMonth, isTradingDay } = require('../src/core/calendar');
const { backtest } = require('../src/core/backtest');
const { PaperBroker } = require('../src/core/broker/paper');
const { createBroker } = require('../src/core/broker');
const { Engine } = require('../src/core/engine');
const { setups, byId } = require('../src/core/setups');
const os = require('os'), path = require('path'), fs = require('fs');

const walk = (n, seed = 1) => { let x = 100, s = seed; return Array.from({ length: n }, () => { s = (s * 16807) % 2147483647; x *= 1 + ((s / 2147483647) - 0.48) * 0.03; return x; }); };
const barsFrom = (closes, start = '2024-01-02') => {
  const out = []; const d = new Date(start + 'T12:00:00Z');
  for (const c of closes) { while ([0, 6].includes(d.getUTCDay()) || !isTradingDay(d.toISOString().slice(0, 10))) d.setUTCDate(d.getUTCDate() + 1);
    out.push({ date: d.toISOString().slice(0, 10), o: c, h: c, l: c, c, rawClose: c }); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
};

test('RSI matches pandas ewm(alpha=1/n, adjust=False)', () => {
  const r = rsi([1, 2, 1, 2, 3, 2], 2);
  // step 1: au=1 ad=0 -> 100; step 2: au=.5 ad=.5 -> 50
  assert.ok(Number.isNaN(r[0]));
  assert.strictEqual(r[1], 100);
  assert.strictEqual(r[2], 50); // au=.5 ad=.5
});

test('RSI trigger price is the boundary', () => {
  const c = walk(300);
  const p = rsiTriggerPrice(c, 2, 10);
  const below = rsi([...c, p - 0.001], 2).at(-1), above = rsi([...c, p + 0.001], 2).at(-1);
  assert.ok(below < 10 && above >= 10, `${below} ${above}`);
});

test('SMA cross price', () => {
  const c = walk(50), p = smaCrossPrice(c, 5);
  const s = sma([...c, p + 0.01], 5).at(-1);
  assert.ok(p + 0.01 > s);
  assert.ok(p - 0.01 < sma([...c, p - 0.01], 5).at(-1));
});

test('NYSE holidays 2026 and 2027', () => {
  assert.deepStrictEqual([...holidays(2026)], ['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25']);
  assert.ok(holidays(2027).has('2027-12-24') && holidays(2027).has('2027-03-26'));
  assert.ok(!holidays(2022).has('2021-12-31'));
  const dec = tradingDaysOfMonth(2026, 12);
  assert.strictEqual(dec.at(-2), '2026-12-30');
});

test('every setup implements the interface and backtests', () => {
  const bars = barsFrom(walk(900, 7));
  for (const s of setups) {
    for (const k of ['id', 'name', 'prepare', 'entry', 'exit', 'describe']) assert.ok(s[k], `${s.id} missing ${k}`);
    const r = backtest(s, bars, { extra: { '^VIX': bars } });
    assert.ok(r.trades.length > 0, s.id);
    for (const t of r.trades) assert.ok(t.exitDate > t.entryDate);
    const d = s.describe(s.prepare(bars, { '^VIX': bars }), bars.length - 1, null);
    assert.ok(['signal', 'watch', 'idle', 'off'].includes(d.state), `${s.id} state ${d.state}`);
  }
});

test('RSI2 pullback exits at the time stop', () => {
  const s = byId['rsi2-pullback'];
  const ctx = { c: Array(30).fill(100), exit: Array(30).fill(200), r: [], trend: [] };
  assert.strictEqual(s.exit(ctx, 19, 10), null);
  assert.match(s.exit(ctx, 20, 10), /10-day/);
});

test('turn of month enters on the 2nd-to-last trading day and holds 4 days', () => {
  const s = byId['turn-of-month'];
  const bars = barsFrom(Array(80).fill(100), '2026-10-01');
  const ctx = s.prepare(bars);
  const entries = bars.filter((b, i) => s.entry(ctx, i)).map(b => b.date);
  assert.deepStrictEqual(entries.slice(0, 2), ['2026-10-29', '2026-11-27']);
});

test('paper broker buys, sells and keeps cash right', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ed-')), 'p.json');
  const b = new PaperBroker(f, { startingCash: 10000 });
  b.buy({ setupId: 'x', symbol: 'SPY', price: 100, dollars: 5000, date: '2026-01-02' });
  assert.throws(() => b.buy({ setupId: 'x', symbol: 'SPY', price: 100, dollars: 5000, date: '2026-01-02' }));
  const t = b.sell({ setupId: 'x', symbol: 'SPY', price: 110, date: '2026-01-05', reason: 'test' });
  assert.strictEqual(t.pnl, 500);
  assert.strictEqual(new PaperBroker(f).account().cash, 10500);
});

test('live brokers are locked', () => {
  assert.throws(() => createBroker('alpaca', { dataDir: os.tmpdir() }), /locked/);
});

test('engine auto-trades only inside the close window', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ed-')), 'p.json');
  const broker = new PaperBroker(f, { startingCash: 100000 });
  // Uptrend then a sharp 3-day drop => RSI2 < 10 above the 200d SMA
  const closes = Array.from({ length: 260 }, (_, i) => 100 + i * 0.3).concat([176, 173, 170]);
  const bars = barsFrom(closes); bars.at(-1).partial = true;
  let minutes = 120;
  const fetcher = async sym => ({ symbol: sym, bars, session: { isOpen: true, minutesToClose: minutes, open: 0, close: 0 } });
  const settings = { data: { autoTrade: true, tradeWindowMinutes: 10, tradeDollars: 10000, aPlusSizeMultiplier: 1, setups: { 'turn-of-month': { enabled: false } } } };
  const e = new Engine({ setups, broker, settings, fetcher, log: { info() {}, error() {} } });
  await e.refresh();
  const c = e.snapshot.cards.find(x => x.symbol === 'SPY');
  assert.strictEqual(c.state, 'signal');
  assert.strictEqual(broker.positions().length, 0);
  minutes = 8; await e.refresh();
  assert.strictEqual(broker.positions().length, 2); // SPY and QQQ (same fake bars)
  await e.refresh();
  assert.strictEqual(broker.positions().length, 2); // no double buys
});
