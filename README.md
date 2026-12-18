# Edge Deck

A Windows desktop trading deck. It watches a short list of **selective, tested setups** on the
S&P indexes, shows each one's live status, and paper-trades them automatically near the close.
It is built so that more setups can be added and a real broker can be plugged in later.

> **Paper only.** No real broker or real money is connected. Live trading is locked in code
> (`LIVE_TRADING_ENABLED = false` in `src/core/broker/index.js`).

## Install on Windows

1. Open the repo's **Actions** tab → latest **Build Windows app** run → download **EdgeDeck-Windows**
   (or the `latest` release once this is on `main`).
2. Run `Edge Deck Setup x.y.z.exe` (installer) or `EdgeDeck-portable-x.y.z.exe` (no install).
   The app is unsigned, so Windows SmartScreen may ask: *More info → Run anyway*.
3. Leave it running (it sits in the tray when you close the window). Auto paper-trades happen in the
   last 10 minutes before the 4:00 pm ET close, so the PC must be on then.

Or from source: `npm install` then `npm start`.

## What you see

- **Live**: one card per setup and symbol. States: **BUY SIGNAL**, **WATCH** (close to triggering),
  **NO SETUP**, **FILTER OFF**, **IN TRADE**, **EXIT NOW**. Each card shows the exact price that would
  trigger the signal or the exit at today's close, so you know in advance.
- **Paper account**: equity, cash, open positions, activity log.
- **Backtest**: run any setup on any symbol over its full Yahoo history with the same code the deck trades.
- **Trades**: closed paper trades.
- **Settings**: size per position, A+ size multiplier, trade window, symbols per setup, notifications,
  start with Windows.

## Setups

| Setup | Rules | Tested 2010-2026 (out of sample) |
|---|---|---|
| RSI(2) pullback | Close above 200-day SMA and RSI(2) < 10 → buy at the close. Exit on the first close above the 5-day SMA or after 10 days. **A+** when VIX closes above 20. | SPY 146 trades, 72% win, +0.43%/trade, PF 2.0. QQQ 151, 69%, +0.49%, PF 2.0 |
| Turn of month | Buy at the close of the 2nd-to-last trading day, sell at the close of the 3rd trading day of next month. | SPY 203 trades, 58% win, +0.27%/trade, PF 1.4. QQQ 59%, +0.39%, PF 1.5 |

Research: https://claude.ai/artifact/Y3142vvRHgEkk4jDyLubjA. Signals use the daily close; entering
at the next open instead roughly halves the edge, which is why the deck acts just before the close.

`npm run backtest` prints these numbers from live Yahoo data. `npm run status` prints today's deck in the terminal.

## Adding a setup

Copy `src/core/setups/_template.js`, implement `prepare`, `entry`, `exit` and `describe`, and add it
to `src/core/setups/index.js`. The live deck, auto-trader, backtest and settings pick it up.

## Architecture

```
src/core/            plain Node, no Electron (testable, reusable by a headless runner)
  data/yahoo.js      daily bars (dividend-adjusted) + session open/close from Yahoo
  indicators.js      RSI (Wilder), SMA, trigger-price solvers
  calendar.js        NYSE trading calendar from the holiday rules
  setups/            one file per setup
  engine.js          refresh loop, card states, auto-trade in the close window, alerts
  backtest.js        generic close-to-close backtester
  broker/            broker interface; paper.js today, live brokers later
src/main/            Electron main process, tray, notifications, IPC
src/ui/              the dashboard (no frameworks)
```

### Road to automatic real trading

1. Run paper for a while and compare fills with the backtest.
2. Pick a broker (e.g. Alpaca or IBKR for SPY/QQQ, a futures broker for MES/ES) and add
   `src/core/broker/<name>.js` with the same methods as `PaperBroker`.
3. Only with explicit approval: flip the lock, add credentials, start small.
