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
    }

    async init() {
        await this.reschedule(true)
    }

    async reschedule(executeNow) {
        await kvStore.load();
        var schedules = kvStore.getDefault("automation", []);

        const [currEvent, nextEvent] = await dateHelper.getCurrentAndNextEvent(schedules);

        if (currEvent.action === data.EventActions.NONE) {
            system.displayOff();
        }
        
        if (executeNow) {
            this.executeEvent(currEvent);
        }

        // Also drops the pending job if the schedules no longer contain any event
        this.reset();
        if (nextEvent.action !== data.EventActions.NONE)
            this.scheduleEvent(nextEvent);
    }

    executeEvent(event) {
        var eventData = event.data;

        if (event.action == data.EventActions.START) {
            system.displayOn();
            if (eventData.mode == 'slide') {
                slideshow.restart(eventData.data);
            }
        }

        if (event.action == data.EventActions.STOP) {
            system.displayOff();
            slideshow.stop();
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

    // Kept apart from the schedule job, so ending a timed slideshow cannot drop the next scheduled event
    scheduleManualStop(event) {
        this.cancelManualStop();
        this.manualStop = createNewJob(event);
    }

    cancelManualStop() {
        if (this.manualStop !== undefined)
            this.manualStop.stop();
        this.manualStop = undefined;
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
