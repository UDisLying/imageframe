(() => {
    'use strict';

    const form = document.getElementById('automationform');
    const list = document.getElementById('schedules');
    let nextIndex = list.children.length;

    function setDirty() {
        $('#save-state').text(ui.t('UnsavedChanges'));
        $('#save-schedules').prop('disabled', false).closest('.action-bar').addClass('is-sticky');
        $('#schedule-preview-hint').text(ui.t('UnsavedSchedulePreview'));
        // Applying uses the saved schedules, so it waits for pending changes
        $('#apply-schedules').prop('disabled', true);
        $('#schedules-empty').prop('hidden', list.children.length > 0);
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
            eventsList.replaceChildren();

            for (const event of preview.events) {
                const item = document.createElement('li');
                item.className = 'schedule-preview-event schedule-preview-' + event.action;
                const time = document.createElement('time');
                time.textContent = event.time;
                const action = document.createElement('span');
                action.textContent = ui.t(event.action === 'start' ? 'ScheduledStart' : 'ScheduledStop');
                const name = document.createElement('strong');
                name.textContent = event.name;
                item.append(time, action, name);
                eventsList.append(item);
            }

            status.textContent = preview.events.length
                ? ui.t('UpcomingEvents')
                : ui.t('NoUpcomingEvents');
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
        setDirty();
        schedule.scrollIntoView({ block: 'nearest' });
    });

    $(list).on('click', '[data-schedule-delete]', function() {
        $(this).closest('[data-schedule]').remove();
        setDirty();
    });

    $(list).on('input change', 'input', function() {
        summarize($(this).closest('[data-schedule]'));
        setDirty();
    });
    // A collapsed schedule would otherwise hide why saving is blocked
    form.addEventListener('invalid', (event) => {
        event.target.closest('details').open = true;
    }, true);

    $(list).children().each((_, schedule) => summarize(schedule));
    loadSchedulePreview();
})();
