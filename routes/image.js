const express = require('express');
const multer = require('multer');
const router = express.Router();
const crypto = require('crypto');
const fs = require('fs');
const config = require('../util/config');
const storage = require('../util/storage');

const diskStorage = multer.diskStorage({
    destination: function(req, file, cb) {
        cb(null, config.getTmpImagePath());
    },
    filename: function(req, file, cb) {
        cb(null, crypto.randomBytes(16).toString('hex'));
    }
});

function fileFilter(req, file, cb) {
    if (file.mimetype === 'image/png' || file.mimetype === 'image/jpeg') {
        return cb(null, true);
    }
    const error = new Error('Unsupported image type');
    error.status = 415;
    cb(error);
}

const upload = multer({
    storage: diskStorage,
    fileFilter,
    limits: { fileSize: 32 * 1024 * 1024, files: 1 },
});

router.get('/', async function(req, res) {
    res.render('image', {
        title: res.__('Photos'),
        page: 'library',
        folders: storage.summarizeContainers(),
        images: storage.buildImageMap(),
    });
});

router.get('/list/:container', function(req, res) {
    const { container } = req.params;

    res.json(storage.listImages(container));
});

router.get('/thumbnail/:container/:image', async function(req, res, next) {
    try {
        const thumbnailPath = await storage.getThumbnailPath(req.params.container, req.params.image);
        return res.sendFile(thumbnailPath, { dotfiles: 'allow' });
    } catch (error) {
        return next(error);
    }
});

router.use('/view', express.static(config.getContainersPath()));

router.post('/upload', function(req, res, next) {
    upload.single('fimgn')(req, res, async function(error) {
        if (error) {
            return next(error);
        }
        if (!req.file) {
            return res.status(400).json({ error: res.__('UploadNoFile') });
        }

        let name;
        let uploadError;
        try {
            name = await storage.addImage(req.body.fdirn, req.file.path, req.file.originalname);
        } catch (error) {
            uploadError = error;
        }
        try {
            fs.rmSync(req.file.path, { force: true });
        } catch (error) {
            return next(error);
        }
        if (uploadError) {
            return next(uploadError);
        }
        return res.status(201).json({ name });
    });
});

router.post('/delete', upload.none(), function(req, res) {
    var dir = req.body.fdird;
    var imgs = req.body.fimgd;
    if (typeof imgs === 'string') {
        imgs = [imgs];
    }

    storage.deleteImages(dir, imgs)

    res.redirect('/image')
});

router.use('/upload', function(error, req, res, next) {
    if (res.headersSent) {
        return next(error);
    }

    const status = error instanceof multer.MulterError
        ? error.code === 'LIMIT_FILE_SIZE' ? 413 : 400
        : error.status || 500;
    if (status >= 500) {
        console.error('Image upload failed:', error);
    }
    const messageKeys = {
        400: 'UploadRequestInvalid',
        404: 'UploadDirectoryMissing',
        413: 'UploadTooLarge',
        415: 'UploadUnsupportedType',
        422: 'UploadInvalidImage',
    };
    res.status(status).json({ error: res.__(messageKeys[status] || 'UploadServerError') });
});

module.exports = router;
