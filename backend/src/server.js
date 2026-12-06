const app = require('./app');
const { PORT } = require('./config/env');
const logger = require('./services/logger');

logger.server('SERVER_STARTED', { port: PORT, pid: process.pid });
const server = app.listen(PORT, () => {
  console.log(`nyaya server running on port ${PORT}`);
  logCourtIdentity();
  startCaseRunner();
});

/**
 * P0-5: the automatic case runner starts after listen (juror evidence calls go through this same server's x402
 * gateway on loopback). On by default; RUNNER_ENABLED=false turns it off for this process and /health says so.
 */
function startCaseRunner() {
  let runner;
  try {
    runner = require('./services/runner');
  } catch (error) {
    // The API keeps serving; /health reports the runner as not running, and the real load error is logged.
    logger.error('RUNNER_LOAD_FAILED', { message: error.message, stack: error.stack });
    console.error(`case runner failed to load: ${error.message}`);
    return;
  }
  const flag = String(process.env.RUNNER_ENABLED ?? 'true').trim().toLowerCase();
  if (['false', '0', 'no', 'off'].includes(flag)) {
    runner.markDisabled();
    logger.server('RUNNER_DISABLED', { RUNNER_ENABLED: flag });
    console.log('case runner disabled (RUNNER_ENABLED=false)');
    return;
  }
  runner.startRunner();
  console.log('case runner started');
}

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
  try {
    require('./services/runner').stopRunner();
  } catch (error) {
    logger.error('RUNNER_STOP_FAILED', { message: error.message });
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
