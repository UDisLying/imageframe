const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const express = require('express');

const testDirectory = path.join(os.tmpdir(), `imageframe-tests-${process.pid}`);
global.__dataBase = testDirectory;
global.__projectBase = testDirectory;

const kvStore = require('../util/kvstore');
const data = require('../util/data');
const dateHelper = require('../util/datehelper');
const logsRouter = require('../routes/logs');
const logsApp = express().use('/logs', logsRouter);

test('slide settings preserve a zero transition and reject out-of-range values', () => {
    const settings = data.ModeSlide.FromData({
        SLIDE_IMAGE_TIME: '30',
        SLIDE_TRANSITION_TIME: '0',
    });

    assert.equal(settings.timePerSlide, 30);
    assert.equal(settings.transitionTime, 0);

    const invalidSettings = data.ModeSlide.FromData({
        SLIDE_IMAGE_TIME: '0',
        SLIDE_TRANSITION_TIME: '1001',
    });
    assert.equal(invalidSettings.timePerSlide, 30);
    assert.equal(invalidSettings.transitionTime, 200);
});

test('saved slide settings retain a zero transition', async (t) => {
    await fs.mkdir(path.join(testDirectory, 'settings'), { recursive: true });
    t.after(() => fs.rm(testDirectory, { recursive: true, force: true }));

    kvStore.set('defaults', { slide: { timePerSlide: 30, transitionTime: 0 } });
    await kvStore.save();

    const settings = await data.ModeSlide.Configuration();
    assert.equal(settings.transitionTime, 0);
});

test('key-value store saves atomically and restores saved values', async (t) => {
    await fs.mkdir(path.join(testDirectory, 'settings'), { recursive: true });
    t.after(() => fs.rm(testDirectory, { recursive: true, force: true }));

    kvStore.set('automation', [{ name: 'evening' }]);
    await kvStore.save();
    kvStore.set('automation', []);
    await kvStore.load();

    assert.deepEqual(kvStore.get('automation'), [{ name: 'evening' }]);
    assert.deepEqual(await fs.readdir(path.join(testDirectory, 'settings')), ['kvstore.json']);
});

test('key-value store reports corrupt data without replacing in-memory state', async (t) => {
    await fs.mkdir(path.join(testDirectory, 'settings'), { recursive: true });
    await fs.writeFile(path.join(testDirectory, 'settings', 'kvstore.json'), '{invalid', 'utf-8');
    t.after(() => fs.rm(testDirectory, { recursive: true, force: true }));

    kvStore.set('preserved', true);
    await assert.rejects(kvStore.load(), /Unable to parse key-value store/);
    assert.equal(kvStore.get('preserved'), true);
});

test('concurrent key-value updates preserve both changes', async (t) => {
    await fs.mkdir(path.join(testDirectory, 'settings'), { recursive: true });
    t.after(() => fs.rm(testDirectory, { recursive: true, force: true }));

    await kvStore.update((settings) => {
        settings.defaults = {};
    });

    await Promise.all([
        kvStore.update(async (settings) => {
            await new Promise((resolve) => setTimeout(resolve, 10));
            settings.defaults.slide = { transitionTime: 0 };
        }),
        kvStore.update((settings) => {
            settings.automation = [{ name: 'evening' }];
        }),
    ]);
    await kvStore.load();

    assert.deepEqual(kvStore.get('defaults'), { slide: { transitionTime: 0 } });
    assert.deepEqual(kvStore.get('automation'), [{ name: 'evening' }]);
});

test('logs endpoint returns only a bounded tail', async (t) => {
    const previousEnvironment = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    const logPath = path.join(testDirectory, 'imageframe.log');
    await fs.mkdir(testDirectory, { recursive: true });
    t.after(async () => {
        if (previousEnvironment === undefined) {
            delete process.env.NODE_ENV;
        } else {
            process.env.NODE_ENV = previousEnvironment;
        }
        await fs.rm(testDirectory, { recursive: true, force: true });
    });

    const lines = Array.from({ length: 700 }, (_, index) => `line-${index}: ${'x'.repeat(1024)}`);
    await fs.writeFile(logPath, lines.join('\n'), 'utf-8');

    const server = await new Promise((resolve, reject) => {
        const instance = logsApp.listen(0, '127.0.0.1', () => resolve(instance));
        instance.once('error', reject);
    });
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
    }));

    const response = await fetch(`http://127.0.0.1:${server.address().port}/logs`);
    assert.equal(response.status, 200);
    const { logs: tail } = await response.json();
    assert.ok(tail.length < 500);
    assert.ok(tail.every((line) => /^line-\d+: x+$/.test(line)));
    assert.equal(tail.at(-1), lines.at(-1));
});

test('scheduling handles DST boundaries, overnight durations, and overlaps', async (t) => {
    const previousTimeZone = process.env.TZ;
    process.env.TZ = 'Europe/Berlin';
    t.after(() => {
        if (previousTimeZone === undefined) {
            delete process.env.TZ;
        } else {
            process.env.TZ = previousTimeZone;
        }
    });

    const springTransition = dateHelper.constructDate(new Date(2026, 2, 29), { hours: 2, minutes: 30 });
    assert.equal(springTransition.getHours(), 3);
    assert.equal(springTransition.getMinutes(), 30);

    const fallTransition = dateHelper.constructDate(new Date(2026, 9, 25), { hours: 2, minutes: 30 });
    assert.equal(fallTransition.getHours(), 2);
    assert.equal(fallTransition.getTimezoneOffset(), -120);

    const overnight = {
        name: 'overnight',
        modeName: 'slide',
        modeData: {},
        schedulingInformation: {
            days: { thursday: true },
            holidays: 'ignore',
            startTime: { hours: 23, minutes: 30 },
            hours: 2,
            minutes: 15,
        },
    };
    const overnightEvents = dateHelper.getScheduleEvents(
        [overnight],
        new Date(2025, 11, 31),
        [],
        2
    );
    const overnightStop = overnightEvents.find((event) => event.action === data.EventActions.STOP);
    assert.equal(overnightStop.date.getDate(), 2);
    assert.equal(overnightStop.date.getHours(), 1);
    assert.equal(overnightStop.date.getMinutes(), 45);

    const makeSchedule = (name, startHour, hours) => ({
        name,
        modeName: 'slide',
        modeData: {},
        schedulingInformation: {
            days: { monday: true },
            holidays: 'ignore',
            startTime: { hours: startHour, minutes: 0 },
            hours,
            minutes: 0,
        },
    });
    const [activeEvent, nextEvent] = await dateHelper.getCurrentAndNextEvent(
        [makeSchedule('earlier', 10, 3), makeSchedule('later', 11, 1)],
        new Date(2026, 0, 5, 11, 30),
        []
    );
    assert.equal(activeEvent.scheduleName, 'later');
    assert.equal(nextEvent.action, data.EventActions.STOP);
    assert.equal(nextEvent.scheduleName, 'later');
});
