(() => {
    'use strict';

    const form = document.getElementById('slide-settings');
    const player = document.querySelector('[data-player]');
    let dirty = false;

    function setDirty(value) {
        dirty = value;
        $('#save-state').text(ui.t(value ? 'UnsavedChanges' : 'Saved'));
        $('#save-settings').prop('disabled', !value).closest('.action-bar').toggleClass('is-sticky', value);
    }

    function hasSelectedFolder() {
        return $(form).find('[name="SLIDE_DIRS"]:checked').length > 0;
    }

    async function save() {
        if (!hasSelectedFolder()) {
            ui.toast(ui.t('SelectDirectoryFirst'), true);
            return false;
        }
        if (!form.reportValidity() || !await ui.post('/slide/save', new FormData(form))) {
            return false;
        }
        player.dataset.hasFolders = 'true';
        setDirty(false);
        ui.toast(ui.t('Saved'));
        return true;
    }

    function duration() {
        const preset = $('[name="duration"]:checked').val();
        if (preset === 'custom') {
            return {
                SLIDE_SHOW_HOURS: $('#SLIDE_SHOW_HOURS').val(),
                SLIDE_SHOW_MINUTES: $('#SLIDE_SHOW_MINUTES').val(),
            };
        }
        return { SLIDE_SHOW_HOURS: Math.floor(preset / 60), SLIDE_SHOW_MINUTES: preset % 60 };
    }

    // The server starts the saved configuration, so pending changes are saved first
    async function start() {
        if (dirty && !await save()) {
            return;
        }
        if (player.dataset.hasFolders !== 'true') {
            ui.toast(ui.t('SelectDirectoryFirst'), true);
            return;
        }
        if (await ui.post('/slide/start', duration())) {
            ui.toast(ui.t('SlideshowStarted'));
        }
    }

    $(form).on('input change', () => setDirty(true));
    $(form).on('submit', (event) => {
        event.preventDefault();
        save();
    });

    window.addEventListener('beforeunload', (event) => {
        if (dirty) {
            event.preventDefault();
            event.returnValue = '';
        }
    });

    $('[name="duration"]').on('change', function() {
        $('#custom-duration').prop('hidden', this.value !== 'custom');
    });

    $('#start-slideshow').on('click', start);
    player.addEventListener('player:start', (event) => {
        event.preventDefault();
        start();
    });
})();
