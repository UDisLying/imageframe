const path = require('path');
const config = require('./config');

// Used while no folder with images is selected, so there is still something to show
const FALLBACK_TOTAL_IMAGES = 12;

// Stands in for the patched fbi during development: reports the same status fields
// and reacts to the same commands, but only ever shows the placeholder
class FbiSimulator {

    constructor(onStatus) {
        this.onStatus = onStatus;
        this.status = null;
        this.timer = undefined;
        this.interval = 0;
    }

    start({ secondsPerImage, totalImages, statusline }) {
        this.interval = secondsPerImage * 1000;
        this.status = {
            // Served by a development-only route in app.js
            image_path: path.join(config.getFoldersPath(), 'Demo', 'placeholder.svg'),
            image_number: 1,
            total_images: totalImages || FALLBACK_TOTAL_IMAGES,
            image_width: 1920,
            image_height: 1080,
            scale_factor: 1,
            tagged: false,
            paused: false,
            statusline,
        };
        this.#restartTimer();
        this.#report();
    }

    stop() {
        clearInterval(this.timer);
        this.status = null;
    }

    send(command) {
        if (!this.status) {
            return;
        }

        if (command === 'pause') {
            this.status.paused = !this.status.paused;
            this.#restartTimer();
        } else if (command === 'next' || command === 'prev') {
            this.#step(command === 'next' ? 1 : -1);
            // The fbi fork pauses on manual navigation
            this.status.paused = true;
            this.#restartTimer();
        } else if (command === 'statusline') {
            this.status.statusline = !this.status.statusline;
        } else {
            return;
        }
        this.#report();
    }

    #step(offset) {
        const { image_number: number, total_images: total } = this.status;
        this.status.image_number = (number - 1 + offset + total) % total + 1;
    }

    #restartTimer() {
        clearInterval(this.timer);
        if (!this.status.paused) {
            this.timer = setInterval(() => {
                this.#step(1);
                this.#report();
            }, this.interval);
        }
    }

    #report() {
        this.onStatus({ timestamp: Math.floor(Date.now() / 1000), ...this.status });
    }
}

module.exports = FbiSimulator;
