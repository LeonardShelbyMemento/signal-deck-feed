'use strict';
/* Edge Deck renderer. All text goes through textContent (el()) so nothing from the network is parsed as HTML. */
const $ = s => document.querySelector(s);
let view = null;

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : String(k));
  return n;
}
const money = (x, d = 0) => (x < 0 ? '-' : '') + '$' + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (x, d = 2) => (x >= 0 ? '+' : '') + x.toFixed(d) + '%';
const cls = x => (x > 0 ? 'up' : x < 0 ? 'down' : '');
const STATE = { signal: 'BUY SIGNAL', watch: 'WATCH', idle: 'NO SETUP', off: 'FILTER OFF', 'in-trade': 'IN TRADE', exit: 'EXIT NOW' };

// ---------- tabs ----------
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('active', x === b));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
}));

// ---------- render ----------
function render(v) {
  view = v;
  renderMarket(v);
  $('#autoTrade').checked = !!v.settings.autoTrade;
  $('#updated').textContent = v.updatedAt ? 'Updated ' + new Date(v.updatedAt).toLocaleTimeString() : '';
  renderSetups(v);
  renderAccount(v);
  renderEvents(v);
  renderTrades(v);
  renderSettings(v);
  $('#errors').replaceChildren(...(v.errors || []).map(e => el('div', {}, 'Data error: ' + e)));
}

function renderMarket(v) {
  const s = v.session, m = $('#market');
  if (!s) { m.textContent = 'Market status unknown'; return; }
  const left = Math.round((s.close - Date.now()) / 60000);
  if (s.isOpen && left > 0) {
    const h = Math.floor(left / 60), mm = left % 60;
    m.replaceChildren(el('span', { class: 'dot ' + (v.inTradeWindow ? 'window' : 'open') }),
      v.inTradeWindow ? el('b', {}, 'Trade window: ') : 'Market open · ',
      `closes in ${h ? h + 'h ' : ''}${mm}m`);
  } else {
    m.replaceChildren(el('span', { class: 'dot' }), 'Market closed');
  }
}

function spark(values, color) {
  const w = 300, h = 42, min = Math.min(...values), max = Math.max(...values), r = max - min || 1;
  const pts = values.map((y, i) => `${(i / (values.length - 1)) * w},${h - 3 - ((y - min) / r) * (h - 6)}`).join(' ');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('class', 'spark');
  const pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  pl.setAttribute('points', pts); pl.setAttribute('fill', 'none'); pl.setAttribute('stroke', color); pl.setAttribute('stroke-width', '1.5');
  pl.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.append(pl);
  return svg;
}

function card(c) {
  const actions = [];
  if (c.position) actions.push(el('button', { class: 'btn small ghost', onclick: () => order('sell', c.key) }, 'Close (paper)'));
  else if (c.state === 'signal' || c.state === 'watch' || c.state === 'idle') actions.push(el('button', { class: 'btn small ' + (c.state === 'signal' ? 'green' : 'ghost'), onclick: () => order('buy', c.key) }, 'Buy (paper)'));
  if (c.state === 'signal' || c.state === 'exit') actions.push(el('span', { class: 'muted small' }, c.autoTrade && view.settings.autoTrade ? `Auto in the last ${view.settings.tradeWindowMinutes} min` : 'Auto-trade off'));
  return el('div', { class: 'card ' + c.state },
    el('div', { class: 'card-top' },
      el('span', { class: 'sym' }, c.symbol),
      el('span', { class: 'price' }, c.price.toFixed(2)),
      c.change != null ? el('span', { class: 'chg ' + cls(c.change) }, pct(c.change)) : null,
      c.grade && (c.state === 'signal' || c.state === 'watch') ? el('span', { class: 'grade', title: 'A+ when VIX is above 20' }, c.grade) : null,
      el('span', { class: 'pill ' + c.state }, STATE[c.state] || c.state.toUpperCase())),
    spark(c.spark, c.state === 'signal' ? '#2fbf71' : c.state === 'exit' ? '#a371f7' : '#4c8dff'),
    el('div', { class: 'metrics' }, (c.metrics || []).map(m => el('span', { class: 'chip' + (m.good ? ' good' : '') }, m.label + ' ', el('b', {}, m.value)))),
    ...(c.levels || []).map(l => el('div', { class: 'level' }, l.label + ' ', el('b', {}, l.value.toFixed(2)))),
    c.position ? el('div', { class: 'pos' }, `${c.position.qty} sh @ ${c.position.entryPrice.toFixed(2)} since ${c.position.entryDate} · `,
      el('span', { class: 'chg ' + cls(c.position.pnl) }, `${money(c.position.pnl)} (${pct(c.position.ret)})`)) : null,
    el('div', { class: 'note' }, c.note),
    c.research ? el('div', { class: 'research' }, 'Tested 2010-2026: ' + c.research) : null,
    el('div', { class: 'card-actions' }, actions));
}

function renderSetups(v) {
  const box = $('#setups');
  const groups = v.setups.filter(s => s.enabled).map(s => {
    const cards = v.cards.filter(c => c.setupId === s.id);
    return el('div', { class: 'setup' },
      el('div', { class: 'setup-head' }, el('h2', {}, s.name), el('span', { class: 'muted' }, s.summary),
        s.research?.link ? el('a', { href: s.research.link, target: '_blank', class: 'small' }, 'Research') : null),
      el('details', { class: 'rules' }, el('summary', {}, 'Rules'), el('ul', {}, s.rules.map(r => el('li', {}, r))),
        s.research?.note ? el('p', {}, s.research.note) : null),
      el('div', { class: 'cards' }, cards.length ? cards.map(card) : el('div', { class: 'empty' }, v.updatedAt ? 'No data yet.' : 'Loading prices…')));
  });
  box.replaceChildren(...(groups.length ? groups : [el('div', { class: 'empty' }, 'No setups enabled. Turn one on in Settings.')]));
}

function renderAccount(v) {
  const a = v.account, total = a.equity - a.startingCash;
  const stat = (k, val, c = '') => el('div', { class: 'stat' }, el('div', { class: 'k' }, k), el('div', { class: 'v ' + c }, val));
  $('#account').replaceChildren(stat('Equity', money(a.equity)), stat('P&L', money(total), cls(total)),
    stat('Cash', money(a.cash)), stat('Realized', money(a.realizedPnl), cls(a.realizedPnl)));
  const pos = v.cards.filter(c => c.position);
  $('#positions').replaceChildren(pos.length ? el('table', {}, el('tr', {}, ['Symbol', 'Setup', 'Qty', 'P&L'].map(h => el('th', {}, h))),
    pos.map(c => el('tr', {}, el('td', {}, c.symbol), el('td', {}, c.setupName), el('td', {}, c.position.qty),
      el('td', { class: cls(c.position.pnl) }, pct(c.position.ret))))) : el('div', { class: 'empty' }, 'Flat. Waiting for a setup.'));
}

function renderEvents(v) {
  $('#events').replaceChildren(...(v.events.length ? v.events.map(e => el('li', {}, el('time', {}, new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })), e.text))
    : [el('li', { class: 'muted' }, 'Nothing yet today.')]));
}

function renderTrades(v) {
  const t = v.trades;
  $('#tradesTable').replaceChildren(t.length ? el('table', {},
    el('tr', {}, ['Symbol', 'Setup', 'Entry', 'Exit', 'Qty', 'Buy', 'Sell', 'Return', 'P&L', 'Reason'].map(h => el('th', {}, h))),
    t.map(x => el('tr', {}, el('td', {}, x.symbol), el('td', {}, (v.setups.find(s => s.id === x.setupId) || {}).name || x.setupId), el('td', {}, x.entryDate), el('td', {}, x.exitDate), el('td', {}, x.qty),
      el('td', {}, x.entryPrice.toFixed(2)), el('td', {}, x.exitPrice.toFixed(2)), el('td', { class: cls(x.ret) }, pct(x.ret)),
      el('td', { class: cls(x.pnl) }, money(x.pnl, 2)), el('td', {}, x.reason)))) : el('div', { class: 'empty' }, 'No closed trades yet.'));
}

let settingsShown = false;
function renderSettings(v) {
  const s = v.settings;
  if (!settingsShown) {
    $('#sDollars').value = s.tradeDollars; $('#sAPlus').value = s.aPlusSizeMultiplier; $('#sWindow').value = s.tradeWindowMinutes;
    $('#sCash').value = s.startingCash; $('#sNotify').checked = s.notifications; $('#sBackground').checked = s.runInBackground;
    $('#sStartup').checked = s.startWithWindows;
    $('#setupSettings').replaceChildren(...v.setups.map(x => el('div', { class: 'setup-cfg', 'data-id': x.id },
      el('b', {}, x.name), el('span', { class: 'muted small' }, x.summary),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', class: 'cfg-enabled', checked: x.enabled ? '' : null }), ' Show on deck'),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', class: 'cfg-auto', checked: x.autoTrade ? '' : null }), ' Auto paper-trade'),
      el('span', {}, 'Symbols'), el('input', { class: 'cfg-symbols', value: x.symbols.join(', ') }))));
    const sel = $('#btSetup');
    sel.replaceChildren(...v.setups.map(x => el('option', { value: x.id }, x.name)));
    settingsShown = true;
  }
}

// ---------- actions ----------
async function order(action, key) {
  try { render(await window.deck.order(action, key)); } catch (e) { alert(e.message); }
}
$('#refresh').addEventListener('click', async () => { $('#refresh').disabled = true; try { render(await window.deck.refresh()); } finally { $('#refresh').disabled = false; } });
$('#autoTrade').addEventListener('change', async e => render(await window.deck.saveSettings({ autoTrade: e.target.checked })));
$('#saveSettings').addEventListener('click', async () => {
  const setups = {};
  document.querySelectorAll('.setup-cfg').forEach(r => {
    setups[r.dataset.id] = { enabled: r.querySelector('.cfg-enabled').checked, autoTrade: r.querySelector('.cfg-auto').checked,
      symbols: r.querySelector('.cfg-symbols').value.split(/[\s,]+/).filter(Boolean) };
  });
  $('#saveStatus').textContent = 'Saving…';
  render(await window.deck.saveSettings({ tradeDollars: $('#sDollars').value, aPlusSizeMultiplier: $('#sAPlus').value, tradeWindowMinutes: $('#sWindow').value,
    startingCash: $('#sCash').value, notifications: $('#sNotify').checked, runInBackground: $('#sBackground').checked, startWithWindows: $('#sStartup').checked, setups }));
  $('#saveStatus').textContent = 'Saved';
  settingsShown = false; renderSettings(view);
});
$('#resetPaper').addEventListener('click', async () => {
  if (confirm('Reset the paper account? Positions and trade history are cleared.')) render(await window.deck.resetPaper());
});

// ---------- backtest ----------
$('#btRun').addEventListener('click', async () => {
  const setupId = $('#btSetup').value, symbol = $('#btSymbol').value.trim().toUpperCase(), from = $('#btFrom').value || '2010-01-01';
  $('#btStatus').textContent = 'Downloading full history…'; $('#btRun').disabled = true;
  try {
    const r = await window.deck.backtest(setupId, symbol, from);
    $('#btStatus').textContent = '';
    renderBacktest(r);
  } catch (e) { $('#btStatus').textContent = e.message; }
  finally { $('#btRun').disabled = false; }
});

function renderBacktest(r) {
  const s = r.stats;
  if (!s.n) { $('#btResult').replaceChildren(el('div', { class: 'panel empty' }, 'No trades in that period.')); return; }
  const tile = (k, v, c = '') => el('div', { class: 'tile stat' }, el('div', { class: 'k' }, k), el('div', { class: 'v ' + c }, v));
  const svg = curve(s.curve);
  $('#btResult').replaceChildren(
    el('div', { class: 'tiles' }, tile('Trades', s.n), tile('Win rate', s.winRate.toFixed(0) + '%'), tile('Avg trade', pct(s.avgTrade), cls(s.avgTrade)),
      tile('Profit factor', Number.isFinite(s.profitFactor) ? s.profitFactor.toFixed(2) : '∞'), tile('Total', pct(s.totalReturn, 0), cls(s.totalReturn)),
      tile('Max drawdown', pct(s.maxDrawdown, 1), 'down'), tile('Avg days held', s.avgDays.toFixed(1))),
    el('div', { class: 'panel' }, el('h3', {}, `${r.symbol} equity, compounding every trade since ${r.from}`), svg),
    el('div', { class: 'panel' }, el('h3', {}, 'Last 40 trades'), el('table', {},
      el('tr', {}, ['Entry', 'Exit', 'Days', 'Return', 'Grade', 'Exit reason'].map(h => el('th', {}, h))),
      r.trades.map(t => el('tr', {}, el('td', {}, t.entryDate), el('td', {}, t.exitDate), el('td', {}, t.days),
        el('td', { class: cls(t.ret) }, pct(t.ret * 100)), el('td', {}, t.grade || ''), el('td', {}, t.reason))))));
}

function curve(points) {
  const w = 1000, h = 240, ys = points.map(p => p.equity), min = Math.min(1, ...ys), max = Math.max(...ys), r = max - min || 1;
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('class', 'curve');
  const y = v => h - 8 - ((v - min) / r) * (h - 16);
  const base = document.createElementNS(NS, 'line');
  Object.entries({ x1: 0, x2: w, y1: y(1), y2: y(1), stroke: '#263040', 'stroke-dasharray': '4 4' }).forEach(([k, v]) => base.setAttribute(k, v));
  const pl = document.createElementNS(NS, 'polyline');
  pl.setAttribute('points', [[0, y(1)], ...ys.map((v, i) => [((i + 1) / ys.length) * w, y(v)])].map(p => p.join(',')).join(' '));
  Object.entries({ fill: 'none', stroke: '#4c8dff', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }).forEach(([k, v]) => pl.setAttribute(k, v));
  svg.append(base, pl);
  return svg;
}

// ---------- boot ----------
window.deck.onUpdate(render);
window.deck.get().then(render);
setInterval(() => view && renderMarket(view), 30_000);
