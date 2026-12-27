const fs = require('fs/promises');
const crypto = require('crypto');
const config = require('./config');

class KeyValueStore {

    constructor(filePath) {
        this.filePath = filePath;
        this.data = {};
        this.operationQueue = Promise.resolve();
    }

    async load() {
        return this.runExclusive(async () => {
            this.data = await this.read();
        });
    }

    async save() {
        return this.runExclusive(() => this.write(this.data));
    }

    async update(mutator) {
        return this.runExclusive(async () => {
            const data = await this.read();
            await mutator(data);
            await this.write(data);
            this.data = data;
        });
    }

    runExclusive(operation) {
        const result = this.operationQueue.then(operation);
        this.operationQueue = result.catch(() => {});
        return result;
    }

    async read() {
        let content;
        try {
            content = await fs.readFile(this.filePath, 'utf-8');
        } catch (error) {
            if (error.code === 'ENOENT') {
                return {};
            }
            throw error;
        }

        let data;
        try {
            data = JSON.parse(content);
        } catch (error) {
            throw new Error('Unable to parse key-value store', { cause: error });
        }
        if (data === null || Array.isArray(data) || typeof data !== 'object') {
            throw new Error('Key-value store must contain a JSON object');
        }
        return data;
    }

    async write(data) {
        const content = JSON.stringify(data, null, 2);
        const temporaryPath = `${this.filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
        try {
            await fs.writeFile(temporaryPath, content, { encoding: 'utf-8', flag: 'wx' });
            await fs.rename(temporaryPath, this.filePath);
        } catch (error) {
            await fs.rm(temporaryPath, { force: true });
            throw error;
        }
    }

    set(key, value) {
        this.data[key] = value;
    }

    get(key) {
        return this.data[key];
    }

    getDefault(key, def) {
        const val = this.data[key];
        if (val !== undefined) {
            return val;
        }
        return def;
    }

    has(key) {
        return key in this.data;
    }

    del(key) {
        delete this.data[key];
    }

    getAll() {
        return this.data;
    }

}

const kvStore = new KeyValueStore(config.getKVStorePath());
module.exports = kvStore;
