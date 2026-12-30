const express = require('express');
const router = express.Router();
const multer = require('multer');
const createError = require('http-errors');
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
        folders: storage.summarizeFolders(),
        scheduleData: scheduleData,
        emptySchedule: empSchedule,
        saved: req.query.saved === '1',
    });
});

router.get('/preview', async function(req, res) {
    await kvStore.load();
    const schedules = kvStore.getDefault('automation', []);
    const now = new Date();
    const preview = await dateHelper.getUpcomingWindows(schedules, now);

    res.json({
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        holidaysAvailable: preview.holidaysAvailable,
        days: groupByDay(preview.windows, now, res),
    });
});

// Grouped here because day boundaries follow the time zone of the frame, not of the browser
function groupByDay(windows, now, res) {
    const format = (options) => new Intl.DateTimeFormat(res.getLocale(), options);
    const time = format({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const weekday = format({ weekday: 'short' });
    const dayOfMonth = format({ day: 'numeric' });
    const month = format({ month: 'short' });
    const fullDate = format({ weekday: 'long', month: 'long', day: 'numeric' });

    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const relativeNames = {
        [now.toDateString()]: res.__('Today'),
        [tomorrow.toDateString()]: res.__('Tomorrow'),
    };

    const days = new Map();
    for (const window of windows) {
        // A window that started yesterday and is still running belongs to today
        const date = window.start > now ? window.start : now;
        const key = date.toDateString();
        if (!days.has(key)) {
            days.set(key, {
                relative: relativeNames[key] || null,
                label: fullDate.format(date),
                weekday: weekday.format(date),
                day: dayOfMonth.format(date),
                month: month.format(date),
                windows: [],
            });
        }

        const minutes = Math.round((window.end - window.start) / 60000);
        days.get(key).windows.push({
            start: time.format(window.start),
            end: time.format(window.end),
            endsLater: window.end.toDateString() !== key,
            active: window.start <= now,
            duration: [
                Math.floor(minutes / 60) && Math.floor(minutes / 60) + ' h',
                minutes % 60 && minutes % 60 + ' min',
            ].filter(Boolean).join(' '),
            name: window.name || res.__('Schedule'),
        });
    }
    return [...days.values()];
}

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
            const hours = Number(extractedData.DURATION_HOURS);
            const minutes = Number(extractedData.DURATION_MINUTES);
            if (!Number.isInteger(hours) || hours < 0 || hours > 23
                || !Number.isInteger(minutes) || minutes < 0 || minutes > 59
                || hours * 60 + minutes < 1) {
                throw createError(400, res.__('ScheduleDurationRequired'));
            }
            const selectedDays = Array.isArray(extractedData.DAYS_SELECTED)
                ? extractedData.DAYS_SELECTED
                : [extractedData.DAYS_SELECTED].filter(Boolean);
            if (!selectedDays.length && extractedData.HOLIDAY_SELECTION !== 'on') {
                throw createError(400, res.__('ScheduleDayRequired'));
            }
            const selectedFolders = Array.isArray(extractedData.SLIDE_DIRS)
                ? extractedData.SLIDE_DIRS
                : [extractedData.SLIDE_DIRS].filter(Boolean);
            if (!selectedFolders.length) {
                throw createError(400, res.__('ScheduleFolderRequired'));
            }
            schedules.push(data.Schedule.FromData(extractedData));
        }
    }

    await kvStore.update((settings) => {
        settings.automation = schedules;
    });

    await scheduler.reschedule(true);
    res.redirect('/automation?saved=1');
});

router.post('/apply', async function(req, res) {
    await scheduler.reschedule(true);
    res.redirect('/automation');
});

module.exports = router;
