'use strict';
// Daily bars from Yahoo Finance's public chart API.
// Prices are dividend/split adjusted (same as the research), and the bar for today
// is included while the market is open (its close is the latest price).

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) EdgeDeck/0.1';

async function fetchDaily(symbol, { years = 3, fetchImpl = fetch } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const p1 = years === 'max' ? 0 : now - Math.round(years * 365.25 * 86400);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
    `?period1=${p1}&period2=${now + 86400}&interval=1d&includeAdjustedClose=true&includePrePost=false`;
  const res = await fetchImpl(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Yahoo ${symbol}: HTTP ${res.status}`);
  return parseChart(await res.json());
}

function parseChart(json) {
  const r = json && json.chart && json.chart.result && json.chart.result[0];
  if (!r) throw new Error('Yahoo: empty response' + (json?.chart?.error ? ` (${json.chart.error.description})` : ''));
  const q = r.indicators.quote[0];
  const adj = r.indicators.adjclose && r.indicators.adjclose[0].adjclose;
  const bars = [];
  for (let i = 0; i < r.timestamp.length; i++) {
    const c = q.close[i];
    if (c == null || q.open[i] == null) continue;
    const f = adj && adj[i] != null ? adj[i] / c : 1;
    bars.push({
      t: r.timestamp[i] * 1000,
      date: isoDateNY(r.timestamp[i] * 1000),
      o: q.open[i] * f, h: q.high[i] * f, l: q.low[i] * f, c: c * f,
      rawClose: c, v: q.volume[i],
    });
  }
  const m = r.meta;
  const reg = m.currentTradingPeriod && m.currentTradingPeriod.regular;
  const nowS = Date.now() / 1000;
  const session = reg ? {
    open: reg.start * 1000,
    close: reg.end * 1000,
    isOpen: nowS >= reg.start && nowS < reg.end,
    minutesToClose: Math.round((reg.end - nowS) / 60),
  } : null;
  // If today's session is open (or done) the last bar is today's; mark it partial while open.
  if (session && bars.length && bars[bars.length - 1].date === isoDateNY(session.open) && session.isOpen) {
    bars[bars.length - 1].partial = true;
  }
  return {
    symbol: m.symbol,
    price: m.regularMarketPrice,
    priceTime: m.regularMarketTime * 1000,
    session,
    bars,
  };
}

function isoDateNY(ms) {
  return new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

module.exports = { fetchDaily, parseChart, isoDateNY };
