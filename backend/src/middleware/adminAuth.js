const crypto = require('crypto');
const { ADMIN_API_KEY } = require('../config/env');

/**
 * Operator-only gate: requires the x-admin-key header to equal ADMIN_API_KEY (constant-time compare).
 * If ADMIN_API_KEY is not configured, every operator route is closed (401), never open.
 */
function requireAdmin(req, res, next) {
  const provided = req.get('x-admin-key');
  if (!ADMIN_API_KEY || typeof provided !== 'string') {
    return res.status(401).json({ error: 'Admin authentication required' });
  }
  const expected = Buffer.from(ADMIN_API_KEY);
  const actual = Buffer.from(provided);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return res.status(401).json({ error: 'Admin authentication required' });
  }
  next();
}

module.exports = { requireAdmin };
