const app = require('./app');
const { PORT } = require('./config/env');
const logger = require('./services/logger');

logger.server('SERVER_STARTED', { port: PORT, pid: process.pid });
const server = app.listen(PORT, () => {
  console.log(`nyaya server running on port ${PORT}`);
  logCourtIdentity();
});

/** P0-1: log the Court's real Hedera account id + live HBAR balance on boot (or the real reason it can't). */
async function logCourtIdentity() {
  try {
    const { getBalance, verifyKeyMatchesAccount } = require('./services/court/courtSigner');
    await verifyKeyMatchesAccount();
    const identity = await getBalance();
    logger.server('COURT_IDENTITY', identity);
    console.log(`court ${identity.accountId} (${identity.evmAddress}) balance ${identity.balanceTinybar} tinybar`);
  } catch (error) {
    logger.error('COURT_IDENTITY_UNAVAILABLE', { message: error.message });
    console.error(`court identity unavailable: ${error.message}`);
  }
}

function shutdown(signal) {
  logger.server('SERVER_SHUTDOWN', { signal });
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
