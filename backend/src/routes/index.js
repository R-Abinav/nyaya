const express = require('express');
const jurorRoutes = require('./juror');
const jurorsRoutes = require('./jurors');
const caseRoutes = require('./caseRoutes');
const demoRoutes = require('./demoRoutes');
const configRoutes = require('./configRoutes');
const activityRoutes = require('./activityRoutes');

const router = express.Router();

router.use('/juror', jurorRoutes);
router.use('/jurors', jurorsRoutes);
router.use('/cases', caseRoutes);
// Operator-only (every route behind middleware/adminAuth.js); not part of the public surface.
router.use('/demo', demoRoutes);
router.use('/config', configRoutes);
router.use('/activity', activityRoutes);

module.exports = router;
