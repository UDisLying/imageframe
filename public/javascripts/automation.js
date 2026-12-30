(() => {
    'use strict';

    const form = document.getElementById('automationform');
    const list = document.getElementById('schedules');
    let nextIndex = list.children.length;
    let submitting = false;

    function setDirty() {
        $('#save-state').text(ui.t('UnsavedChanges'));
        $('#save-schedules').prop('disabled', false).closest('.action-bar').addClass('is-sticky');
        $('#schedule-preview-hint').text(ui.t('UnsavedSchedulePreview'));
        $('#schedules-empty').prop('hidden', list.children.length > 0);
    }

    function validateDuration(schedule) {
        const hours = Number($(schedule).find('[name^="DURATION_HOURS"]').val());
        const minutes = Number($(schedule).find('[name^="DURATION_MINUTES"]').val());
        $(schedule).find('[name^="DURATION_HOURS"]')[0].setCustomValidity(
            hours * 60 + minutes >= 1 ? '' : ui.t('ScheduleDurationRequired')
        );
    }

    function scheduleError(schedule) {
        const hasDay = $(schedule).find('[name^="DAYS_SELECTED"]:checked').length > 0;
        const holidayMode = $(schedule).find('[name^="HOLIDAY_SELECTION"]:checked').val();
        if (!hasDay && holidayMode !== 'on') {
            return ui.t('ScheduleDayRequired');
        }
        if (!$(schedule).find('[name^="SLIDE_DIRS"]:checked').length) {
            return ui.t('ScheduleFolderRequired');
        }
        return '';
    }

    function element(tag, className, text) {
        const node = document.createElement(tag);
        node.className = className;
        node.textContent = text || '';
        return node;
    }

    function renderWindow(window) {
        const item = element('li', 'preview-window' + (window.active ? ' is-active' : ''));

        const time = element('span', 'preview-time');
        time.append(element('time', '', window.start), ' – ', element('time', '', window.end));
        if (window.endsLater) {
            const marker = element('sup', '', '+1');
            marker.setAttribute('aria-hidden', 'true');
            time.append(marker, element('span', 'visually-hidden', ' ' + ui.t('NextDay')));
        }

        const name = element('span', 'preview-name');
        name.append(element('strong', '', window.name));
        if (window.active) {
            name.append(element('span', 'preview-badge', ui.t('ActiveNow')));
        }

        item.append(time, name, element('span', 'preview-duration', window.duration));
        return item;
    }

    function renderDay(day) {
        const item = element('li', 'preview-day');
        item.classList.toggle('is-relative', !!day.relative);

        const tile = element('div', 'preview-date');
        tile.setAttribute('aria-hidden', 'true');
        tile.append(
            element('span', '', day.relative || day.weekday),
            element('strong', '', day.day),
            element('span', '', day.month),
        );

        const heading = element('h3', 'visually-hidden', [day.relative, day.label].filter(Boolean).join(', '));
        const windows = element('ul', 'preview-windows');
        windows.append(...day.windows.map(renderWindow));
        item.append(tile, heading, windows);
        return item;
    }

    async function loadSchedulePreview() {
        const status = document.getElementById('schedule-preview-status');
        const eventsList = document.getElementById('schedule-preview-events');
        try {
            const response = await fetch('/automation/preview');
            if (!response.ok) {
                throw new Error(response.statusText);
            }
            const preview = await response.json();
            document.getElementById('schedule-timezone').textContent =
                ui.t('TimeZone') + ': ' + (preview.timeZone || ui.t('LocalTime'));
            $('#holiday-calendar-warning').prop('hidden', preview.holidaysAvailable);
            eventsList.replaceChildren(...preview.days.map(renderDay));

            status.textContent = preview.days.length
                ? ui.t('UpcomingEvents')
                : ui.t('NoUpcomingEvents');
            // The list speaks for itself, only screen readers need the announcement
            status.classList.toggle('visually-hidden', preview.days.length > 0);
        } catch (error) {
            console.error('Failed to load schedule preview:', error);
            status.textContent = ui.t('SchedulePreviewUnavailable');
            eventsList.replaceChildren();
            $('#holiday-calendar-warning').prop('hidden', true);
        }
    }

    function summarize(schedule) {
        const $schedule = $(schedule);
        const days = $schedule.find('[name^="DAYS_SELECTED"]:checked')
            .map((_, input) => $(input).next('[data-day]').text()).get().join(' ');
        const time = $schedule.find('[name^="START_TIME"]').val();
        const hours = Number($schedule.find('[name^="DURATION_HOURS"]').val());
        const minutes = Number($schedule.find('[name^="DURATION_MINUTES"]').val());
        const duration = [hours && hours + ' h', minutes && minutes + ' min'].filter(Boolean).join(' ');

        $schedule.find('[data-schedule-summary]').text([days, time, duration].filter(Boolean).join(' · '));
        $schedule.find('[data-schedule-name]').text($schedule.find('[name^="SCHEDULE_NAME"]').val() || '—');
    }

    $('#new-schedule').on('click', () => {
        const id = 'item' + nextIndex;
        nextIndex += 1;

        const template = document.getElementById('schedule-template').innerHTML.replaceAll('__ID__', id);
        const schedule = $(template.trim())[0];
        const name = $(schedule).find('[data-schedule-name]').text() + ' #' + nextIndex;
        $(schedule).find('[name^="SCHEDULE_NAME"]').val(name);
        schedule.open = true;
        list.append(schedule);

        summarize(schedule);
        validateDuration(schedule);
        setDirty();
        schedule.scrollIntoView({ block: 'start' });
    });

    $(list).on('click', '[data-schedule-delete]', function() {
        $(this).closest('[data-schedule]').remove();
        setDirty();
    });

    $(list).on('input change', 'input', function() {
        const schedule = $(this).closest('[data-schedule]');
        summarize(schedule);
        validateDuration(schedule);
        setDirty();
    });
    // A collapsed schedule would otherwise hide why saving is blocked
    form.addEventListener('invalid', (event) => {
        event.target.closest('details').open = true;
    }, true);
    form.addEventListener('submit', (event) => {
        const invalidSchedule = [...list.children].find(scheduleError);
        if (invalidSchedule) {
            event.preventDefault();
            invalidSchedule.open = true;
            invalidSchedule.scrollIntoView({ block: 'center' });
            ui.toast(scheduleError(invalidSchedule), true);
            return;
        }
        submitting = true;
    });

    window.addEventListener('beforeunload', (event) => {
        if (!submitting && !$('#save-schedules').prop('disabled')) {
            event.preventDefault();
            event.returnValue = '';
        }
    });

    $(list).children().each((_, schedule) => {
        summarize(schedule);
        validateDuration(schedule);
    });
    loadSchedulePreview();

    list.addEventListener('focusout', (event) => {
        const input = event.target;
        if (!input.matches('[name^="START_TIME"]') || !/^\d{3,4}$/.test(input.value)) {
            return;
        }

        const digits = input.value;
        const hours = digits.length === 3
            ? digits[0] === '0' ? digits.slice(0, 2) : '0' + digits[0]
            : digits.slice(0, 2);
        const minutes = digits.length === 3
            ? digits[0] === '0' ? '0' + digits[2] : digits.slice(1)
            : digits.slice(2);
        input.value = hours + ':' + minutes;
        summarize(input.closest('[data-schedule]'));
    });
})();
