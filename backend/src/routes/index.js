const express = require('express');
const jurorRoutes = require('./juror');
const jurorsRoutes = require('./jurors');
const caseRoutes = require('./caseRoutes');
const demoRoutes = require('./demoRoutes');
const configRoutes = require('./configRoutes');
const activityRoutes = require('./activityRoutes');
const fleetRoutes = require('./fleetRoutes');

const router = express.Router();

router.use('/juror', jurorRoutes);
router.use('/jurors', jurorsRoutes);
router.use('/cases', caseRoutes);
// Operator-only (every route behind middleware/adminAuth.js); not part of the public surface.
router.use('/demo', demoRoutes);
router.use('/config', configRoutes);
router.use('/activity', activityRoutes);
// Juror fleet (P1-1): read-only; writes are CLI-only (backend/scripts/fleet.js).
router.use('/fleet', fleetRoutes);

module.exports = router;
