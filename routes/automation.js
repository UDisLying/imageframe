const express = require('express');
const router = express.Router();
const multer = require('multer');
const kvStore = require('../util/kvstore');
const storage = require('../util/storage');
const Time = require('../util/time');
const scheduler = require('../util/scheduler');
const data = require('../util/data');
const dateHelper = require('../util/datehelper');

const upload = multer();

router.get('/', async function(req, res) {
    await kvStore.load();
    var scheduleData = kvStore.getDefault("automation", [])
    for (var i = 0; i < scheduleData.length; i++) {
        scheduleData[i]["schedulingInformation"]["startTime"] = convertTime(scheduleData[i]["schedulingInformation"], "startTime");
    }
    var empSchedule = data.Schedule.Default();
    empSchedule["schedulingInformation"]["startTime"] = convertTime(empSchedule["schedulingInformation"], "startTime");

    res.render('automation', {
        title: res.__('Automation'),
        page: 'automation',
        folders: storage.summarizeContainers(),
        scheduleData: scheduleData,
        emptySchedule: empSchedule,
    });
});

router.get('/preview', async function(req, res) {
    await kvStore.load();
    const schedules = kvStore.getDefault('automation', []);
    const preview = await dateHelper.getUpcomingEvents(schedules);
    const formatDate = new Intl.DateTimeFormat(res.getLocale(), {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });

    res.json({
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        holidaysAvailable: preview.holidaysAvailable,
        events: preview.events.map(event => ({
            time: formatDate.format(event.date),
            action: event.action === data.EventActions.START ? 'start' : 'stop',
            name: event.name || res.__('Schedule'),
        })),
    });
});

function convertTime(data, entry) {
    if (entry in data) {
        return new Time(data[entry]).toString();
    } else {
        return new Time(0, 0).toString();
    }
}

router.post('/save', upload.none(), async function(req, res) {
    var reqData = req.body;

    var schedules = [];
    if ("SCHEDULE_NAME" in reqData) {
        for (const index of Object.keys(reqData.SCHEDULE_NAME)) {
            var extractedData = {};
            for (const [category, categoryData] of Object.entries(reqData)) {
                extractedData[category] = index in categoryData ? categoryData[index] : undefined;
            }
            schedules.push(data.Schedule.FromData(extractedData));
        }
    }

    await kvStore.update((settings) => {
        settings.automation = schedules;
    });

    res.redirect('/automation');
});

router.post('/apply', async function(req, res) {
    await scheduler.reschedule(true);
    res.redirect('/automation');
});

module.exports = router;
