const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const config = require('./config')
const sharp = require('sharp')

const WIDTH = 1920;
const HEIGHT = 1080;
const FILE_SIZE_LIMIT = 32 * 1024 * 1024;
// Leaves room for the duplicate suffix and extension within the 255 byte file system limit
const MAX_BASE_NAME_LENGTH = 200;
const IMAGE_NAME_PATTERN = /^[^/\\\0]+$/;

class Storage {

    constructor() {
        this.imageQueue = Promise.resolve();
    }

    isSafeName(name) {
        return typeof name === 'string'
            && name.length > 0
            && name !== '.'
            && name !== '..'
            && IMAGE_NAME_PATTERN.test(name);
    }

    getContainerPath(name) {
        if (!this.isSafeName(name)) {
            const error = new Error('Invalid directory name');
            error.status = 400;
            throw error;
        }
        return path.join(config.getContainersPath(), name);
    }

    getImagePath(container, image) {
        if (!this.isSafeName(image)) {
            const error = new Error('Invalid image name');
            error.status = 400;
            throw error;
        }
        return path.join(this.getContainerPath(container), image);
    }

    getRegularFileStat(filePath) {
        try {
            const stats = fs.lstatSync(filePath);
            return stats.isFile() ? stats : null;
        } catch (error) {
            if (error.code === 'ENOENT') {
                return null;
            }
            throw error;
        }
    }

    containerExists(name) {
        if (!this.isSafeName(name)) {
            return false;
        }
        const containerPath = this.getContainerPath(name);
        try {
            return fs.lstatSync(containerPath).isDirectory();
        } catch (error) {
            if (error.code === 'ENOENT') {
                return false;
            }
            throw error;
        }
    }

    createContainer(name) {
        if (!this.isSafeName(name)) {
            const error = new Error('Invalid directory name');
            error.status = 400;
            throw error;
        }
        fs.mkdirSync(this.getContainerPath(name));
    }

    renameContainer(name, newName) {
        const oldPath = this.getContainerPath(name);
        const newPath = this.getContainerPath(newName);
        fs.renameSync(oldPath, newPath);
    }

    deleteContainer(name) {
        fs.rmSync(this.getContainerPath(name), { recursive: true, force: true });
    }

    listContainers() {
        const contents = fs.readdirSync(config.getContainersPath());

        const directories = contents.filter((item) => {
            return fs.lstatSync(this.getContainerPath(item)).isDirectory();
        });

        return directories;
    }

    summarizeContainers() {
        return this.listContainers().map((name) => {
            const images = this.listImages(name);
            return { name, count: images.length, cover: images[0] };
        });
    }

    buildImageMap() {
        const data = {};
        const containers = this.listContainers();
        containers.forEach((container) => {
            data[container] = this.listImages(container);
        });
        return data;
    }

    listImages(container) {
        if (!this.containerExists(container)) {
            return [];
        }
        const containerPath = this.getContainerPath(container);

        const contents = fs.readdirSync(containerPath);

        const images = contents.filter((image) => {
            return fs.lstatSync(path.join(containerPath, image)).isFile();
        });

        return images;
    }

    queueImageProcessing(processImage) {
        const operation = this.imageQueue.then(processImage);
        this.imageQueue = operation.catch(() => {});
        return operation;
    }

    addImage(container, sourcePath, originalName) {
        return this.queueImageProcessing(() => this.convertAndStore(container, sourcePath, originalName));
    }

    async getThumbnailPath(container, image) {
        if (!this.containerExists(container)) {
            const error = new Error('Directory not found');
            error.status = 404;
            throw error;
        }
        const sourcePath = this.getImagePath(container, image);
        const sourceStats = this.getRegularFileStat(sourcePath);
        if (!sourceStats) {
            const error = new Error('Image not found');
            error.status = 404;
            throw error;
        }

        const imageKey = crypto.createHash('sha256').update(image).digest('hex');
        const version = crypto.createHash('sha256')
            .update(`${sourceStats.size}:${sourceStats.mtimeMs}:${sourceStats.ctimeMs}`)
            .digest('hex')
            .slice(0, 16);
        const thumbnailDirectory = path.join(this.getContainerPath(container), '.thumbnails', imageKey);
        const thumbnailPath = path.join(thumbnailDirectory, version + '.jpg');
        if (this.getRegularFileStat(thumbnailPath)) {
            return thumbnailPath;
        }

        await this.queueImageProcessing(async () => {
            if (this.getRegularFileStat(thumbnailPath)) {
                return;
            }
            const currentStats = this.getRegularFileStat(sourcePath);
            if (!currentStats) {
                const error = new Error('Image not found');
                error.status = 404;
                throw error;
            }
            if (currentStats.size !== sourceStats.size
                || currentStats.mtimeMs !== sourceStats.mtimeMs
                || currentStats.ctimeMs !== sourceStats.ctimeMs) {
                return;
            }

            fs.mkdirSync(thumbnailDirectory, { recursive: true });
            sharp.cache(false);
            let thumbnail;
            try {
                thumbnail = await sharp(sourcePath)
                    .rotate()
                    .resize({
                        width: 480,
                        height: 270,
                        fit: sharp.fit.inside,
                        withoutEnlargement: true,
                    })
                    .jpeg({ quality: 75 })
                    .toBuffer();
            } catch {
                const error = new Error('Unable to create image thumbnail');
                error.status = 422;
                throw error;
            }

            const temporaryPath = path.join(thumbnailDirectory, '.' + crypto.randomBytes(16).toString('hex') + '.tmp');
            try {
                fs.writeFileSync(temporaryPath, thumbnail, { flag: 'wx' });
                fs.renameSync(temporaryPath, thumbnailPath);
            } finally {
                fs.rmSync(temporaryPath, { force: true });
            }
        });

        const latestStats = this.getRegularFileStat(sourcePath);
        if (!latestStats) {
            const error = new Error('Image not found');
            error.status = 404;
            throw error;
        }
        if (latestStats.size !== sourceStats.size
            || latestStats.mtimeMs !== sourceStats.mtimeMs
            || latestStats.ctimeMs !== sourceStats.ctimeMs) {
            return this.getThumbnailPath(container, image);
        }
        return thumbnailPath;
    }

    async convertAndStore(container, sourcePath, originalName) {
        if (!this.containerExists(container)) {
            const error = new Error('Directory not found');
            error.status = 404;
            throw error;
        }

        const stats = fs.statSync(sourcePath);
        if (stats.size > FILE_SIZE_LIMIT) {
            const error = new Error('File is too large');
            error.status = 413;
            throw error;
        }

        sharp.cache(false);

        const baseName = path.basename(originalName, path.extname(originalName))
            .replace(/[^a-zA-Z0-9_-]/g, '_')
            .slice(0, MAX_BASE_NAME_LENGTH)
            .replace(/^_+|_+$/g, '') || 'image';
        let output;
        try {
            output = await sharp(sourcePath)
                .rotate()
                .resize({
                    width: WIDTH,
                    height: HEIGHT,
                    fit: sharp.fit.contain,
                    background: { r: 0, g: 0, b: 0 },
                })
                .jpeg({ quality: 90 })
                .toBuffer();
        } catch {
            const error = new Error('Invalid image file');
            error.status = 422;
            throw error;
        }

        if (!this.containerExists(container)) {
            const error = new Error('Directory not found');
            error.status = 404;
            throw error;
        }
        const containerPath = this.getContainerPath(container);
        const digest = crypto.createHash('sha256').update(output).digest('hex');
        const temporaryPath = path.join(containerPath, '.' + crypto.randomBytes(16).toString('hex') + '.tmp');
        try {
            fs.writeFileSync(temporaryPath, output, { flag: 'wx' });
            for (let suffix = 0; ; suffix += 1) {
                const name = baseName + (suffix ? '-' + suffix : '') + '.jpg';
                const destination = path.join(containerPath, name);
                let destinationStat;
                try {
                    destinationStat = fs.lstatSync(destination);
                } catch (error) {
                    if (error.code !== 'ENOENT') {
                        throw error;
                    }
                }
                if (destinationStat) {
                    if (destinationStat.isFile()
                        && crypto.createHash('sha256').update(fs.readFileSync(destination)).digest('hex') === digest) {
                        return name;
                    }
                    continue;
                }

                fs.renameSync(temporaryPath, destination);
                return name;
            }
        } finally {
            fs.rmSync(temporaryPath, { force: true });
        }
    }

    deleteImages(container, images) {
        if (!Array.isArray(images)) {
            const error = new Error('Invalid image list');
            error.status = 400;
            throw error;
        }
        images.forEach((image) => this.getImagePath(container, image));
        images.forEach((image) => {
            fs.rmSync(this.getImagePath(container, image));
            const imageKey = crypto.createHash('sha256').update(image).digest('hex');
            fs.rmSync(path.join(this.getContainerPath(container), '.thumbnails', imageKey), {
                recursive: true,
                force: true,
            });
        });
    }

}

const storage = new Storage();
module.exports = storage
