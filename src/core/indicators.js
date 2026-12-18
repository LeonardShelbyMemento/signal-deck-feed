'use strict';
// Indicator math. Matches the Python research scripts (pandas ewm alpha=1/n, adjust=False).

/** Wilder RSI. Returns an array the same length as `closes` (NaN where undefined). */
function rsi(closes, n) {
  const out = new Array(closes.length).fill(NaN);
  const a = 1 / n;
  let au = NaN, ad = NaN;
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    const up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (Number.isNaN(au)) { au = up; ad = dn; }
    else { au = au * (1 - a) + a * up; ad = ad * (1 - a) + a * dn; }
    out[i] = ad === 0 ? 100 : 100 - 100 / (1 + au / ad);
  }
  return out;
}

/** Internal Wilder averages after the last bar, so we can solve for a trigger price. */
function rsiState(closes, n) {
  const a = 1 / n;
  let au = NaN, ad = NaN;
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    const up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (Number.isNaN(au)) { au = up; ad = dn; }
    else { au = au * (1 - a) + a * up; ad = ad * (1 - a) + a * dn; }
  }
  return { au, ad, alpha: a };
}

/**
 * The highest next close at which RSI(n) would be below `threshold`,
 * given the closes so far (the next close is not in `closes`).
 */
function rsiTriggerPrice(closes, n, threshold) {
  const { au, ad, alpha } = rsiState(closes, n);
  const prev = closes[closes.length - 1];
  const k = (100 - threshold) / threshold; // need ad_new > k * au_new
  // Down move d >= 0: au_new = au(1-a), ad_new = ad(1-a) + a d
  const d = (k * au * (1 - alpha) - ad * (1 - alpha)) / alpha;
  if (d >= 0) return prev - d;
  // Already oversold enough that a small up move still qualifies: up move u
  const u = (ad * (1 - alpha) / k - au * (1 - alpha)) / alpha;
  return prev + Math.max(u, 0);
}

function sma(values, n) {
  const out = new Array(values.length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

/** Price the next close needs to exceed for the n-SMA (including that close) to be below it. */
function smaCrossPrice(closes, n) {
  // P > (sum(last n-1) + P)/n  <=>  P > sum(last n-1)/(n-1)
  const last = closes.slice(-(n - 1));
  return last.reduce((s, x) => s + x, 0) / (n - 1);
}

module.exports = { rsi, rsiTriggerPrice, sma, smaCrossPrice };
