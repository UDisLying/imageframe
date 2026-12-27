const express = require('express');
const router = express.Router();
const storage = require('../util/storage');
const data = require('../util/data');

router.get('/', async function(req, res) {
    const folders = storage.summarizeContainers();
    const { directories } = await data.ModeSlide.Configuration();

    res.render('index', {
        title: res.__('Imageframe'),
        page: 'home',
        folders: folders,
        hasSelection: folders.some((folder) => directories.includes(folder.name)),
    });
});

module.exports = router;
