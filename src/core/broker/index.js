'use strict';
// Broker factory. Every broker exposes the same methods as PaperBroker:
//   position(setupId, symbol), positions(), trades(), account(prices),
//   buy({setupId, symbol, price, dollars, date}), sell({setupId, symbol, price, date, reason})
//
// Live brokers (e.g. Alpaca, Interactive Brokers, Tradovate for MES/ES) plug in here later.
// Real-money trading stays locked until Dara explicitly approves connecting a broker.
const { PaperBroker } = require('./paper');

const LIVE_TRADING_ENABLED = false;

function createBroker(kind, { dataDir, startingCash }) {
  if (kind === 'paper') return new PaperBroker(require('path').join(dataDir, 'paper-account.json'), { startingCash });
  if (!LIVE_TRADING_ENABLED) throw new Error('Live trading is locked in this build. Paper only.');
  throw new Error(`Unknown broker: ${kind}`);
}

module.exports = { createBroker, LIVE_TRADING_ENABLED };
