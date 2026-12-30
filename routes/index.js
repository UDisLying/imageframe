const express = require('express');
const router = express.Router();
const storage = require('../util/storage');
const data = require('../util/data');

router.get('/', async function(req, res) {
    const { directories } = await data.ModeSlide.Configuration();

    res.render('index', {
        title: res.__('Imageframe'),
        page: 'home',
        hasSelection: storage.listFolders().some((name) => directories.includes(name)),
    });
});

module.exports = router;
