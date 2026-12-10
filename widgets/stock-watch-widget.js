// Stock Watch: watchlist widget for Scriptable (iOS), companion to Signal Deck.
// Not financial advice. Quotes come from Yahoo Finance's public chart endpoint and can
// be delayed (usually ~15 min for some exchanges, real-time for most US stocks).
//
// Which tickers to show, in this order:
//   1. Widget Parameter: a comma-separated list, e.g.  AAPL, NVDA, SPY, BTC-USD
//      or a read-only GitHub token for FEED_REPO (reads watchlist.json there)
//   2. iCloud Drive > Scriptable > stock-watch.json  ({"tickers": ["AAPL", ...]})
//   3. DEFAULT_TICKERS below
// Sizes: small (3 rows), medium (5 rows), large (12 rows), lock-screen rectangular/inline.
// Tap the widget to open the first ticker on Yahoo Finance.

const FEED_REPO = "LeonardShelbyMemento/signal-deck-feed";
const DEFAULT_TICKERS = ["SPY", "QQQ", "AAPL", "NVDA", "MSFT", "TSLA"];
const REFRESH_MIN = 10;       // iOS treats this as a hint; real refresh is often 15+ min
const CACHE = "stock-watch-cache.json";

// ---------- colours (match Signal Deck) ----------
const C = {
  green: new Color("#3ddc97"),
  red: new Color("#ff6b70"),
  white: Color.white(),
  dim: new Color("#ffffff", 0.72),
  faint: new Color("#ffffff", 0.35),
  chipNeutral: new Color("#ffffff", 0.22),
  chipOk: new Color("#00a862"),
  chipBad: new Color("#e5484d")
};

// ---------- which tickers ----------
function cleanList(list) {
  return (list || []).map(t => String(t).trim().toUpperCase()).filter(t => /^[A-Z0-9.^=\-]{1,15}$/.test(t));
}
async function loadTickers() {
  const param = (args.widgetParameter || "").trim();
  if (param.startsWith("github_pat_") || param.startsWith("ghp_")) {
    try {
      const r = new Request("https://api.github.com/repos/" + FEED_REPO + "/contents/watchlist.json?t=" + Date.now());
      r.headers = { Authorization: "Bearer " + param, Accept: "application/vnd.github.raw+json", "User-Agent": "stock-watch-widget" };
      const j = await r.loadJSON();
      const l = cleanList(j && j.tickers);
      if (l.length) return l;
    } catch (e) {}
  } else if (param) {
    const l = cleanList(param.split(/[,\s]+/));
    if (l.length) return l;
  }
  try {
    const fm = FileManager.iCloud();
    const p = fm.joinPath(fm.documentsDirectory(), "stock-watch.json");
    if (fm.fileExists(p)) {
      if (!fm.isFileDownloaded(p)) await fm.downloadFileFromiCloud(p);
      const l = cleanList(JSON.parse(fm.readString(p)).tickers);
      if (l.length) return l;
    }
  } catch (e) {}
  return DEFAULT_TICKERS;
}

// ---------- quotes ----------
async function fetchQuote(sym) {
  const url = "https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(sym) +
    "?range=1d&interval=5m&includePrePost=false";
  const r = new Request(url);
  r.headers = { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" };
  r.timeoutInterval = 12;
  const j = await r.loadJSON();
  const res = j && j.chart && j.chart.result && j.chart.result[0];
  if (!res) throw new Error((j && j.chart && j.chart.error && j.chart.error.description) || "no data");
  const m = res.meta || {};
  const closes = ((res.indicators && res.indicators.quote && res.indicators.quote[0] && res.indicators.quote[0].close) || [])
    .filter(v => typeof v === "number");
  const price = typeof m.regularMarketPrice === "number" ? m.regularMarketPrice : closes[closes.length - 1];
  const prev = typeof m.chartPreviousClose === "number" ? m.chartPreviousClose : m.previousClose;
  if (typeof price !== "number") throw new Error("no price");
  return {
    sym, price, prev,
    chg: typeof prev === "number" ? price - prev : null,
    pct: typeof prev === "number" && prev ? (price - prev) / prev * 100 : null,
    spark: closes,
    time: m.regularMarketTime ? new Date(m.regularMarketTime * 1000) : new Date(),
    ccy: m.currency || "USD"
  };
}
function cacheFile() { const fm = FileManager.local(); return { fm, p: fm.joinPath(fm.cacheDirectory(), CACHE) }; }
function readCache() {
  try { const { fm, p } = cacheFile(); return fm.fileExists(p) ? JSON.parse(fm.readString(p)) : {}; } catch (e) { return {}; }
}
function writeCache(obj) { try { const { fm, p } = cacheFile(); fm.writeString(p, JSON.stringify(obj)); } catch (e) {} }

async function loadQuotes(tickers) {
  const cache = readCache();
  const out = await Promise.all(tickers.map(async sym => {
    try { const q = await fetchQuote(sym); cache[sym] = Object.assign({}, q, { time: +q.time }); return q; }
    catch (e) {
      const c = cache[sym];
      if (c) return Object.assign({}, c, { time: new Date(c.time), stale: true });
      return { sym, error: e.message || String(e) };
    }
  }));
  writeCache(cache);
  return out;
}

// ---------- US equity session in Eastern time (no holidays) ----------
function nthSunday(year, month, n) {
  const d = new Date(Date.UTC(year, month, 1));
  return 1 + (7 - d.getUTCDay()) % 7 + 7 * (n - 1);
}
function etOffsetHours(d) {
  const y = d.getUTCFullYear();
  const start = Date.UTC(y, 2, nthSunday(y, 2, 2), 7), end = Date.UTC(y, 10, nthSunday(y, 10, 1), 6);
  return (+d >= start && +d < end) ? -4 : -5;
}
function etParts(d) {
  const e = new Date(+d + etOffsetHours(d) * 3600e3);
  return { wd: e.getUTCDay(), h: e.getUTCHours(), m: e.getUTCMinutes() };
}
function marketState(d) {
  const { wd, h, m } = etParts(d), t = h + m / 60;
  if (wd === 0 || wd === 6) return { text: "Closed", color: C.chipNeutral };
  if (t >= 9.5 && t < 16) return { text: "Open", color: C.chipOk };
  if (t >= 4 && t < 9.5) return { text: "Pre-Mkt", color: C.chipNeutral };
  if (t >= 16 && t < 20) return { text: "After-Hrs", color: C.chipNeutral };
  return { text: "Closed", color: C.chipNeutral };
}
function fmtTimeET(date) {
  const { h, m } = etParts(date);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"} ET`;
}

// ---------- formatting ----------
function fmtPrice(v) {
  if (typeof v !== "number") return "—";
  const dp = v >= 1000 ? 1 : v >= 1 ? 2 : 4;
  const [i, f] = v.toFixed(dp).split(".");
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (f ? "." + f : "");
}
function fmtPct(v) { return typeof v === "number" ? (v >= 0 ? "+" : "") + v.toFixed(2) + "%" : "—"; }
function fmtChg(v, ref) {
  if (typeof v !== "number") return "";
  return (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(ref < 1 ? 4 : 2);
}
function dirColor(q) { return typeof q.pct !== "number" ? C.dim : q.pct >= 0 ? C.green : C.red; }

// ---------- drawing ----------
function txt(stack, s, size, color, weight, mono) {
  const t = stack.addText(String(s));
  t.font = mono ? (weight === "bold" ? Font.boldMonospacedSystemFont(size) : Font.mediumMonospacedSystemFont(size))
    : weight === "bold" ? Font.boldSystemFont(size) : weight === "semi" ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color || C.white;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.6;
  return t;
}
function chip(stack, s, color, size) {
  const c = stack.addStack();
  c.backgroundColor = color; c.cornerRadius = 7;
  c.borderWidth = 1; c.borderColor = new Color("#ffffff", 0.35);
  c.setPadding(1, 6, 1, 6);
  txt(c, s, size || 10, C.white, "semi");
  return c;
}
// Intraday sparkline with a dashed previous-close baseline.
function sparkline(q, w, h) {
  const dc = new DrawContext();
  dc.size = new Size(w, h); dc.opaque = false; dc.respectScreenScale = true;
  const pts = q.spark || [];
  if (pts.length < 2) return dc.getImage();
  const vals = typeof q.prev === "number" ? pts.concat([q.prev]) : pts;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
  const pad = 2, y = v => pad + (h - 2 * pad) * (1 - (v - lo) / (hi - lo));
  if (typeof q.prev === "number") {
    dc.setFillColor(new Color("#ffffff", 0.3));
    const by = y(q.prev);
    for (let x = 0; x < w; x += 5) dc.fillRect(new Rect(x, by - 0.5, 2.5, 1));
  }
  // assume a full 6.5h session of 5-min bars (78) so a partial day draws partway across
  const span = Math.max(pts.length - 1, 77);
  const path = new Path();
  pts.forEach((v, i) => { const p = new Point(i / span * w, y(v)); i ? path.addLine(p) : path.move(p); });
  dc.addPath(path);
  dc.setStrokeColor(dirColor(q));
  dc.setLineWidth(1.6);
  dc.strokePath();
  return dc.getImage();
}
function glassGradient() {
  const g = new LinearGradient();
  g.colors = [new Color("#6f8fa8", 0.95), new Color("#2c3e50", 0.92), new Color("#1b2633", 0.95)];
  g.locations = [0, 0.55, 1];
  g.startPoint = new Point(0, 0); g.endPoint = new Point(1, 1);
  return g;
}
async function frosted(fam) { // same optional wallpaper crop trick as Signal Deck
  try {
    const fm = FileManager.iCloud();
    const p = fm.joinPath(fm.documentsDirectory(), "stock-watch-bg-" + fam + ".jpg");
    if (!fm.fileExists(p)) return null;
    if (!fm.isFileDownloaded(p)) await fm.downloadFileFromiCloud(p);
    const img = fm.readImage(p); if (!img) return null;
    const sz = img.size, dc = new DrawContext();
    dc.size = sz; dc.opaque = true; dc.respectScreenScale = false;
    dc.drawImageInRect(img, new Rect(0, 0, sz.width, sz.height));
    dc.setFillColor(new Color("#ffffff", 0.14)); dc.fillRect(new Rect(0, 0, sz.width, sz.height));
    dc.setFillColor(new Color("#000000", 0.18)); dc.fillRect(new Rect(0, sz.height * 0.5, sz.width, sz.height * 0.5));
    return dc.getImage();
  } catch (e) { return null; }
}

function row(w, q, opts) {
  const r = w.addStack(); r.centerAlignContent();
  const name = r.addStack(); name.size = new Size(opts.symW, 0);
  txt(name, q.sym.replace(/-USD$/, ""), opts.size, C.white, "bold");
  if (opts.spark && !q.error) {
    r.addSpacer(4);
    const img = r.addImage(sparkline(q, opts.sparkW, opts.sparkH));
    img.imageSize = new Size(opts.sparkW, opts.sparkH);
  }
  r.addSpacer();
  if (q.error) { txt(r, "n/a", opts.size - 1, C.faint); return; }
  const right = r.addStack(); right.layoutVertically();
  const p = right.addStack(); p.addSpacer();
  txt(p, fmtPrice(q.price) + (q.stale ? "*" : ""), opts.size, C.white, "semi", true);
  if (opts.twoLine) {
    const c = right.addStack(); c.addSpacer();
    txt(c, fmtChg(q.chg, q.price) + "  " + fmtPct(q.pct), opts.size - 3, dirColor(q), "semi", true);
  } else {
    r.addSpacer(6);
    const pill = r.addStack();
    pill.size = new Size(opts.pillW, opts.size + 6);
    pill.cornerRadius = 5; pill.backgroundColor = dirColor(q); pill.centerAlignContent();
    pill.addSpacer(); txt(pill, fmtPct(q.pct), opts.size - 2, new Color("#0b1520"), "bold", true); pill.addSpacer();
  }
}

// ---------- widgets ----------
async function build() {
  const fam = config.widgetFamily || "medium";
  const tickers = await loadTickers();
  const rowsFor = { small: 3, medium: 5, large: 12, accessoryRectangular: 3, accessoryInline: 2 };
  const shown = tickers.slice(0, rowsFor[fam] || 5);
  const quotes = await loadQuotes(shown);
  const now = new Date(), mkt = marketState(now);
  const latest = quotes.filter(q => q.time).map(q => +q.time).sort((a, b) => b - a)[0];

  const w = new ListWidget();
  w.refreshAfterDate = new Date(+now + REFRESH_MIN * 60e3);
  w.url = "https://finance.yahoo.com/quote/" + encodeURIComponent(shown[0] || "SPY");

  if (fam === "accessoryInline") {
    w.addText(quotes.map(q => q.error ? q.sym + " n/a" : `${q.sym} ${fmtPct(q.pct)}`).join("  "));
    return w;
  }
  if (fam === "accessoryRectangular") {
    for (const q of quotes) {
      const r = w.addStack();
      const s = r.addText(q.sym); s.font = Font.boldSystemFont(12);
      r.addSpacer();
      const v = r.addText(q.error ? "n/a" : `${fmtPrice(q.price)} ${fmtPct(q.pct)}`);
      v.font = Font.mediumMonospacedSystemFont(12); v.minimumScaleFactor = 0.6; v.lineLimit = 1;
    }
    return w;
  }

  const frost = await frosted(fam);
  if (frost) w.backgroundImage = frost; else w.backgroundGradient = glassGradient();

  const header = (title) => {
    const h = w.addStack(); h.centerAlignContent();
    txt(h, title, 11, C.dim, "semi"); h.addSpacer(); chip(h, mkt.text, mkt.color, 10);
  };
  const footer = () => {
    const f = w.addStack();
    const stale = quotes.some(q => q.stale);
    txt(f, (latest ? "As of " + fmtTimeET(new Date(latest)) : "No quotes") + (stale ? "  *cached" : ""), 9, C.faint);
  };

  if (fam === "small") {
    w.setPadding(12, 12, 10, 12);
    header("WATCH");
    w.addSpacer(6);
    quotes.forEach((q, i) => { if (i) w.addSpacer(5); row(w, q, { size: 13, symW: 46, twoLine: true }); });
    w.addSpacer();
    footer();
    return w;
  }

  if (fam === "large") {
    w.setPadding(14, 16, 12, 16);
    header("STOCK WATCH");
    w.addSpacer(8);
    quotes.forEach((q, i) => { if (i) w.addSpacer(4); row(w, q, { size: 14, symW: 58, spark: true, sparkW: 110, sparkH: 18, pillW: 70 }); });
    w.addSpacer();
    footer();
    return w;
  }

  // medium (default)
  w.setPadding(12, 16, 10, 16);
  header("STOCK WATCH");
  w.addSpacer(5);
  quotes.forEach((q, i) => { if (i) w.addSpacer(2); row(w, q, { size: 13, symW: 52, spark: true, sparkW: 96, sparkH: 15, pillW: 66 }); });
  w.addSpacer();
  footer();
  return w;
}

function errorWidget(err) {
  const w = new ListWidget();
  w.backgroundColor = new Color("#2b2f3a");
  w.setPadding(12, 12, 12, 12);
  const t = w.addText("Stock Watch error"); t.font = Font.boldSystemFont(13); t.textColor = new Color("#e5484d");
  w.addSpacer(4);
  const m = w.addText(String(err && err.message ? err.message : err)); m.font = Font.systemFont(11); m.textColor = Color.white(); m.minimumScaleFactor = 0.5;
  return w;
}

let widget;
try {
  widget = await build();
} catch (err) {
  console.error(err);
  widget = errorWidget(err);
}
if (config.runsInWidget || config.runsInAccessoryWidget) {
  Script.setWidget(widget);
} else {
  const fam = config.widgetFamily || "medium";
  if (fam === "small") await widget.presentSmall(); else if (fam === "large") await widget.presentLarge(); else await widget.presentMedium();
}
Script.complete();
