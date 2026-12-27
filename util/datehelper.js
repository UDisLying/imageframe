
const retryFetch = require('./fetcher');
const data = require('./data');

const DEFAULT_HOLIDAY_REGION = 'bw';

class DateHelper {

    constructor() {
        this.holidayCache = new Map();
    }

    async getCurrentAndNextEvent(schedules, now = new Date(), holidayDates) {
        holidayDates = holidayDates || await this.getNextHolidayDates();
        const noneEvent = new data.Event(new Date(now), data.EventActions.NONE, {})

        if (Array.isArray(schedules)) {
            const today = new Date(now);
            today.setHours(0, 0, 0, 0);
            today.setDate(today.getDate() - 1);
            const events = this.getScheduleEvents(schedules, today, holidayDates, 9);
            events.sort((e1, e2) => e1.date - e2.date);
            const activeSchedules = new Map();
            for (const event of events) {
                if (event.date > now) {
                    const activeEvent = [...activeSchedules.values()]
                        .sort((first, second) => first.date - second.date)
                        .pop() || noneEvent;
                    return [activeEvent, event];
                }

                if (event.action === data.EventActions.START) {
                    activeSchedules.set(event.scheduleId, event);
                } else if (event.action === data.EventActions.STOP) {
                    activeSchedules.delete(event.scheduleId);
                }
            }

            const activeEvent = [...activeSchedules.values()]
                .sort((first, second) => first.date - second.date)
                .pop() || noneEvent;
            return [activeEvent, noneEvent];
        } else {
            return [noneEvent, noneEvent];
        }
    }

    getScheduleEvents(schedules, start, holidayDates, dayCount) {
        const events = [];
        for (const [scheduleId, schedule] of schedules.entries()) {
            const si = schedule.schedulingInformation;
            const duration = Number(si.hours) * 60 + Number(si.minutes);
            const startMinute = si.startTime.hours * 60 + si.startTime.minutes;
            const endMinute = startMinute + duration;
            const endDayOffset = Math.floor(endMinute / (24 * 60));
            const endTime = {
                hours: Math.floor(endMinute / 60) % 24,
                minutes: endMinute % 60,
            };
            const startDates = this.calculatePossibleTimes(
                si,
                start,
                holidayDates,
                si.startTime,
                dayCount
            );

            for (const startDate of startDates) {
                const startEvent = new data.Event(startDate, data.EventActions.START, {
                    mode: schedule.modeName,
                    data: schedule.modeData,
                });
                startEvent.scheduleId = scheduleId;
                startEvent.scheduleName = schedule.name;
                events.push(startEvent);

                const stopDate = new Date(startDate);
                stopDate.setDate(stopDate.getDate() + endDayOffset);
                stopDate.setHours(endTime.hours, endTime.minutes, 0, 0);
                const stopEvent = new data.Event(stopDate, data.EventActions.STOP, {});
                stopEvent.scheduleId = scheduleId;
                stopEvent.scheduleName = schedule.name;
                events.push(stopEvent);
            }
        }
        return events;
    }

    async getUpcomingEvents(schedules, now = new Date(), days = 7) {
        if (!Array.isArray(schedules) || schedules.length === 0) {
            return { events: [], holidaysAvailable: true };
        }

        const holidayCalendar = await this.getHolidayCalendar();
        const dayStart = new Date(now);
        dayStart.setHours(0, 0, 0, 0);
        dayStart.setDate(dayStart.getDate() - 1);
        const end = new Date(now);
        end.setDate(end.getDate() + days);
        const events = this.getScheduleEvents(schedules, dayStart, holidayCalendar.dates, days + 2)
            .filter(event => event.date > now && event.date < end)
            .map(event => ({
                date: event.date,
                action: event.action,
                name: event.scheduleName,
            }));
        events.sort((first, second) => first.date - second.date);
        return {
            events,
            holidaysAvailable: holidayCalendar.available,
        };
    }

    calculatePossibleTimes(si, start, holidayDates, time, dayCount = 8) {
        var days = [];
        var end = new Date(start);
        end.setDate(end.getDate() + dayCount - 1);
        for (let i = 0; i < dayCount; i++) {
            var dt = new Date(start)
            dt.setDate(dt.getDate() + i);
            var dayName = data.DAYS[dt.getDay()];
            if (dayName in si.days && si.days[dayName])
                days.push(dt);
        }

        var relevantHolidayDates = holidayDates.filter(function(el) {
            var dt = new Date(el);
            return start <= dt && dt <= end;
        });

        if (si.holidays == 'on') {
            days = relevantHolidayDates.concat(days)
                .map(function (date) { return date.getTime() })
                .filter(function (date, i, array) {
                    return array.indexOf(date) === i;
                })
                .map(function (time) { return new Date(time) });
        } else if (si.holidays == 'ignore') {
            // nothing todo
        } else if (si.holidays == 'off') {
            days = days.filter( function(el) {
                return relevantHolidayDates.map(Number).indexOf(+el) < 0;
            });
        }

        var times = [];
        for (var day of days) {
            times.push(this.constructDate(day, time));
        }
        return times;
    }

    async getNextHolidayDates() {
        const holidayCalendar = await this.getHolidayCalendar();
        return holidayCalendar.dates;
    }

    async getHolidayCalendar() {
        const thisYear = new Date().getFullYear();
        const nextYear = thisYear + 1;
        const years = [ thisYear, nextYear ].join(",");
        const cacheKey = `${DEFAULT_HOLIDAY_REGION}:${thisYear}`;
        const cached = this.holidayCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            return cached.value;
        }

        try {
            const response = await retryFetch(getFeiertageURL(years), {}, 3, 1000);
            if (!response.ok) {
                throw new Error(`Holiday API returned HTTP ${response.status}`);
            }
            const value = {
                dates: this.parseFeiertagData(await response.json()),
                available: true,
            };
            this.holidayCache.set(cacheKey, {
                value,
                expiresAt: Date.now() + 12 * 60 * 60 * 1000,
            });
            return value;
        } catch (error) {
            console.error('Failed to load holiday dates:', error);
            const value = { dates: [], available: false };
            this.holidayCache.set(cacheKey, {
                value,
                expiresAt: Date.now() + 5 * 60 * 1000,
            });
            return value;
        }
    }

    parseFeiertagData(data) {
        var dates = [];
        for (const day of data["feiertage"]) {
            var date = new Date(this.convertStringToDate(day["date"]));
            dates.push(date);
        }
        return dates;
    }

    convertStringToDate(dateString) {
        const [year, month, day] = dateString.split('-').map(Number);
        return new Date(year, month - 1, day);
    }

    constructDate(day, time) {
        return new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.hours, time.minutes, 0, 0);
    }
}

function getFeiertageURL(yearSelector) {
    return `https://get.api-feiertage.de?years=${yearSelector}&states=${DEFAULT_HOLIDAY_REGION}`
}

var dateHelper = new DateHelper();
module.exports = dateHelper
