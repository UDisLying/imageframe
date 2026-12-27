const express = require('express');
const router = express.Router();
const system = require('../util/system');

router.post('/on', function(req, res) {
    system.displayOn();
    res.sendStatus(204);
});

router.post('/off', function(req, res) {
    system.displayOff();
    res.sendStatus(204);
});

module.exports = router;
