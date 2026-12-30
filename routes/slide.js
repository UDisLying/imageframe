const express = require('express');
const multer = require('multer');
const router = express.Router();
const storage = require('../util/storage')
const kvStore = require('../util/kvstore');
const data = require('../util/data');
const scheduler = require('../util/scheduler');
const slideshow = require('../util/slideshow');

const upload = multer();

router.get('/', async function(req, res) {
    const folders = storage.summarizeFolders();
    const cfg = await data.ModeSlide.Configuration();

    res.render('slide', {
        title: res.__('Slideshow'),
        page: 'slide',
        folders: folders,
        data: cfg,
        hasSelection: folders.some((folder) => cfg.directories.includes(folder.name)),
    });
});

router.get('/status', async (req, res) => {
    try {
        res.json({
            active: slideshow.isActive,
            status: slideshow.status,
        });
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch display information' });
    }
});

router.get('/outlook', async (req, res) => {
    const { current, next } = await scheduler.getOutlook();
    const locale = res.getLocale();
    const formatTime = (date, namedDay = new Date(), includeDate = false) => {
        const time = new Intl.DateTimeFormat(res.getLocale(), {
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
        }).format(date);
        if (date.toDateString() === namedDay.toDateString()) {
            return time;
        }
        const day = includeDate
            ? new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric' }).format(date)
            : new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(date);
        return `${day} ${time}`;
    };
    const nameOf = (event) => event.scheduleId === undefined
        ? res.__('Manual')
        : event.scheduleName || res.__('Schedule');

    res.json({
        current: current && {
            name: nameOf(current.event),
            end: current.end ? formatTime(current.end) : null,
        },
        next: next && {
            name: nameOf(next.event),
            start: formatTime(next.start, new Date(), true),
            end: next.end ? formatTime(next.end, next.start) : null,
        },
    });
});

// Server-Sent Events endpoint for real-time status updates
router.get('/status/stream', (req, res) => {
    // Set SSE headers
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Cache-Control'
    });

    // Send initial state
    res.write(`data: ${JSON.stringify(slideshow.getState())}\n\n`);

    // Listen for state changes
    const stateChangeHandler = (data) => {
        res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    slideshow.on('slideStateChange', stateChangeHandler);

    // Handle client disconnect
    req.on('close', () => {
        slideshow.removeListener('slideStateChange', stateChangeHandler);
    });

    // Send heartbeat every 30 seconds to keep connection alive
    const heartbeat = setInterval(() => {
        res.write(': heartbeat\n\n');
    }, 30000);

    req.on('close', () => {
        clearInterval(heartbeat);
    });
});

router.post('/save', upload.none(), async function(req, res) {
    var ms = data.ModeSlide.FromData(req.body);

    await kvStore.update((settings) => {
        const defaults = settings.defaults || {};
        defaults.slide = ms;
        settings.defaults = defaults;
    });

    res.json({ success: true, message: 'Settings saved successfully' });
});

router.post('/start', upload.none(), async function(req, res) {
    const duration = data.SlideshowDuration.FromData(req.body);
    const cfg = await data.ModeSlide.Configuration();

    const startEvent = new data.Event(new Date(), data.EventActions.START, { mode: 'slide', data: cfg });
    scheduler.cancelManualStop();
    scheduler.executeEvent(startEvent);
    if (duration.hours > 0 || duration.minutes > 0) {
        var stopDate = new Date();
        stopDate.setHours(stopDate.getHours() + duration.hours);
        stopDate.setMinutes(stopDate.getMinutes() + duration.minutes);
        const endEvent = new data.Event(stopDate, data.EventActions.STOP, {});
        scheduler.scheduleManualStop(endEvent);
    }

    res.json({ success: true, message: 'Slideshow started successfully' });
});

router.post('/stop', function(req, res) {
    const stopEvent = new data.Event(new Date(), data.EventActions.STOP, {});
    scheduler.cancelManualStop();
    scheduler.executeEvent(stopEvent);

    res.json({ success: true, message: 'Slideshow stopped successfully' });
});

router.post('/pause', function(req, res) {
    slideshow.toggle_pause();

    res.json({ success: true, message: 'Slideshow paused successfully' });
});

router.post('/next', function(req, res) {
    slideshow.next_image();

    res.json({ success: true, message: 'Slideshow went to next slide successfully' });
});

router.post('/prev', function(req, res) {
    slideshow.prev_image();

    res.json({ success: true, message: 'Slideshow went to previous slide successfully' });
});

router.post('/statusline', function(req, res) {
    slideshow.toggle_statusline();

    res.json({ success: true, message: 'Slideshow toggled status line successfully' });
});

module.exports = router;