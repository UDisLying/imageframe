const express = require('express');
const router = express.Router();
const config = require('../util/config');
const readLogTail = require('../util/logtail');

router.get('/', async function(req, res) {
    try {
        const logs = await readLogTail(config.getLogsPath());
        return res.json({ logs });
    } catch (error) {
        return res.status(500).json({ error: 'Unable to read log file', logs: [] });
    }
});

module.exports = router;
