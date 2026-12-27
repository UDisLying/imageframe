const fs = require('fs/promises');

const MAX_LOG_BYTES = 256 * 1024;
const MAX_LOG_LINES = 500;

async function readLogTail(filePath) {
    const file = await fs.open(filePath, 'r');
    try {
        const { size } = await file.stat();
        const start = Math.max(0, size - MAX_LOG_BYTES);
        const buffer = Buffer.alloc(size - start);
        const { bytesRead } = await file.read(buffer, 0, buffer.length, start);
        let content = buffer.toString('utf-8', 0, bytesRead);

        if (start > 0) {
            const firstLineEnd = content.indexOf('\n');
            content = firstLineEnd === -1 ? '' : content.slice(firstLineEnd + 1);
        }

        return content.split('\n').slice(-MAX_LOG_LINES);
    } finally {
        await file.close();
    }
}

module.exports = readLogTail;
