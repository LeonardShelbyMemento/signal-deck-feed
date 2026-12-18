'use strict';
// NYSE trading calendar computed from the exchange's holiday rules (no yearly list to maintain).
// Unscheduled closures (national days of mourning, storms) are not known in advance.

const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const dow = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

function nthWeekday(y, m, weekday, n) { // n>=1, or -1 for last
  if (n > 0) { const first = dow(y, m, 1); return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7; }
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return last - ((dow(y, m, last) - weekday + 7) % 7);
}

function easter(y) { // Anonymous Gregorian algorithm
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return [month, day];
}

function observed(y, m, d, { saturdayToFriday = true } = {}) {
  const w = dow(y, m, d);
  const t = new Date(Date.UTC(y, m - 1, d));
  if (w === 6) { if (!saturdayToFriday) return null; t.setUTCDate(d - 1); }
  else if (w === 0) t.setUTCDate(d + 1);
  return t.toISOString().slice(0, 10);
}

const cache = new Map();
function holidays(y) {
  if (cache.has(y)) return cache.get(y);
  const s = new Set();
  const add = x => x && s.add(x);
  add(observed(y, 1, 1, { saturdayToFriday: false })); // NYSE does not close Fri Dec 31
  add(iso(y, 1, nthWeekday(y, 1, 1, 3)));   // MLK
  add(iso(y, 2, nthWeekday(y, 2, 1, 3)));   // Washington's Birthday
  const [em, ed] = easter(y); const gf = new Date(Date.UTC(y, em - 1, ed - 2)); add(gf.toISOString().slice(0, 10));
  add(iso(y, 5, nthWeekday(y, 5, 1, -1)));  // Memorial Day
  if (y >= 2022) add(observed(y, 6, 19));   // Juneteenth
  add(observed(y, 7, 4));
  add(iso(y, 9, nthWeekday(y, 9, 1, 1)));   // Labor Day
  add(iso(y, 11, nthWeekday(y, 11, 4, 4))); // Thanksgiving
  add(observed(y, 12, 25));
  cache.set(y, s);
  return s;
}

function isTradingDay(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const w = dow(y, m, d);
  return w !== 0 && w !== 6 && !holidays(y).has(dateStr);
}

function tradingDaysOfMonth(y, m) {
  const out = [], last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  for (let d = 1; d <= last; d++) { const s = iso(y, m, d); if (isTradingDay(s)) out.push(s); }
  return out;
}

function addMonths(y, m, k) { const t = (y * 12 + (m - 1)) + k; return [Math.floor(t / 12), (t % 12) + 1]; }

module.exports = { isTradingDay, tradingDaysOfMonth, holidays, addMonths };
