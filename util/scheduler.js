var kvStore = require('./kvstore');
var system = require('./system');
var data = require('./data');
var CronJob = require('cron').CronJob;
var dateHelper = require('./datehelper');
var slideshow = require('./slideshow');

class Scheduler {

    constructor() {
        this.activeEvent = undefined;
        this.manualStop = undefined;
        this.manualStopDate = undefined;
        this.playing = undefined;
        this.schedules = [];
    }

    async init() {
        await this.reschedule(true)
    }

    async reschedule(executeNow, { preserveCurrent = false } = {}) {
        await kvStore.load();
        var schedules = kvStore.getDefault("automation", []);
        // Saved changes are only in effect once they were loaded here
        this.schedules = schedules;

        const [currEvent, nextEvent] = await dateHelper.getCurrentAndNextEvent(schedules);

        if (currEvent.action === data.EventActions.NONE) {
            if (this.playing?.scheduleId !== undefined) {
                this.executeEvent(new data.Event(new Date(), data.EventActions.STOP, {}));
            } else if (!slideshow.isActive) {
                system.displayOff();
            }
        } else if (executeNow && (
            !preserveCurrent
            || currEvent.action !== data.EventActions.START
            || this.playing?.scheduleId !== currEvent.scheduleId
        )) {
            this.executeEvent(currEvent);
        }

        // Also drops the pending job if the schedules no longer contain any event
        this.reset();
        if (nextEvent.action !== data.EventActions.NONE)
            this.scheduleEvent(nextEvent);
        else if (schedules.length)
            this.scheduleRefresh();
    }

    executeEvent(event) {
        var eventData = event.data;

        if (event.action == data.EventActions.START) {
            system.displayOn();
            if (eventData.mode == 'slide') {
                this.playing = event;
                slideshow.restart(eventData.data);
            }
        }

        if (event.action == data.EventActions.STOP) {
            system.displayOff();
            this.playing = undefined;
            slideshow.stop();
        }
    }

    async getOutlook() {
        const schedules = this.schedules;
        const holidayDates = schedules.length ? await dateHelper.getNextHolidayDates() : [];
        return dateHelper.getPlaybackOutlook(schedules, {
            playing: slideshow.isActive ? this.playing || {} : null,
            manualStop: this.manualStopDate,
            holidayDates,
        });
    }

    // Slideshow settings and schedules refer to folders by name. Without newName the folder is dropped
    async replaceFolder(name, newName) {
        const replace = (mode) => {
            if (mode?.directories?.includes(name)) {
                mode.directories = mode.directories.flatMap(
                    (directory) => directory === name ? newName ?? [] : directory
                );
            }
        };
        const playing = this.playing?.data.data;
        const affectsPlaying = slideshow.isActive && !!playing?.directories.includes(name);

        await kvStore.update((settings) => {
            replace(settings.defaults?.slide);
            (settings.automation || []).forEach((schedule) => replace(schedule.modeData));
        });

        // Pending events share these objects. Reloading them instead would also put schedule
        // changes into effect that were saved but not applied yet
        this.schedules.forEach((schedule) => replace(schedule.modeData));
        replace(playing);

        // fbi still holds the old file paths
        if (affectsPlaying) {
            if (playing.directories.length) {
                slideshow.restart(playing);
            } else {
                slideshow.stop();
            }
        }
    }

    async integrateChanges() {
        this.reset();
        await this.init();
    }

    reset() {
        if (this.activeEvent !== undefined)
            this.activeEvent.stop();
        this.activeEvent = undefined;
    }

    scheduleEvent(event) {
        this.reset();
        this.activeEvent = createNewJob(event);
    }

    scheduleRefresh() {
        const nextMidnight = new Date();
        nextMidnight.setHours(24, 0, 0, 0);
        this.activeEvent = CronJob.from({
            cronTime: nextMidnight,
            onTick: () => this.reschedule(true, { preserveCurrent: true }),
        });
        this.activeEvent.start();
    }

    // Kept apart from the schedule job, so ending a timed slideshow cannot drop the next scheduled event
    scheduleManualStop(event) {
        this.cancelManualStop();
        this.manualStop = createNewJob(event);
        this.manualStopDate = event.date;
    }

    cancelManualStop() {
        if (this.manualStop !== undefined)
            this.manualStop.stop();
        this.manualStop = undefined;
        this.manualStopDate = undefined;
    }
}

const scheduler = new Scheduler();

function createNewJob(event) {
    const job = CronJob.from({
        cronTime: event.date,
        onTick: async function() {
            scheduler.executeEvent(event);
            await scheduler.reschedule(event.action === data.EventActions.STOP);
        },
    });
    job.start();
    return job;
}

module.exports = scheduler
