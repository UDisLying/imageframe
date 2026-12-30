// Live "now showing" card with transport controls, used on the home and slideshow pages
(() => {
    'use strict';

    const player = document.querySelector('[data-player]');
    const $player = $(player);
    const $image = $player.find('[data-player-image]');
    const $info = $player.find('[data-player-title], [data-player-meta], [data-player-details]');
    const $outlook = $player.find('[data-outlook]');
    let state = { active: false, status: {} };
    let outlookActive;
    let outlookRequest = 0;
    let previewTimer = null;
    let previewCapability = 'unknown';

    function showPlaceholder(text, showHelp = false) {
        $image.prop('hidden', true).removeAttr('src');
        $player.find('[data-player-placeholder]').prop('hidden', false);
        $player.find('[data-player-hint]').text(text);
        $player.find('[data-player-help]').prop('hidden', !showHelp);
    }

    function render() {
        const status = state.status || {};
        const paused = state.active && status.paused;
        const playState = !state.active ? 'stopped' : paused ? 'paused' : 'playing';
        const stateLabel = ui.t({ stopped: 'Stopped', paused: 'Paused', playing: 'Playing' }[playState]);

        $player.find('[data-player-state]').text(stateLabel).attr('data-state', playState);
        $player.find('[data-player-action="prev"], [data-player-action="next"], [data-player-action="statusline"]')
            .prop('disabled', !state.active);

        const toggleLabel = ui.t(state.active ? 'Pause/Resume' : 'Start');
        $player.find('[data-player-action="toggle"]')
            .attr({ title: toggleLabel, 'aria-label': toggleLabel })
            .find('i').attr('class', 'bi ' + (playState === 'playing' ? 'bi-pause-fill' : 'bi-play-fill'));

        if (!state.active) {
            clearTimeout(previewTimer);
            previewTimer = null;
            previewCapability = 'unknown';
            showPlaceholder(ui.t('NothingPlaying'));
            $info.prop('hidden', true);
            return;
        }

        if (!status.image_path) {
            if (previewCapability === 'unknown') {
                showPlaceholder(ui.t('CheckingPreview'));
                if (!previewTimer) {
                    previewTimer = setTimeout(() => {
                        previewTimer = null;
                        if (state.active && !(state.status || {}).image_path) {
                            previewCapability = 'unavailable';
                            render();
                        }
                    }, 15000);
                }
            } else if (previewCapability === 'unavailable') {
                showPlaceholder(ui.t('PreviewUnavailable'), true);
            } else {
                showPlaceholder(ui.t('CheckingPreview'));
            }
            $info.prop('hidden', true);
            return;
        }

        clearTimeout(previewTimer);
        previewTimer = null;
        previewCapability = 'available';
        $info.prop('hidden', false);

        const [folder, name] = status.image_path.split('/').slice(-2);
        const url = '/folders/' + encodeURIComponent(folder) + '/images/' + encodeURIComponent(name);
        if ($image.attr('src') !== url) {
            $image.attr('src', url);
        }
        $image.prop('hidden', false);
        $player.find('[data-player-placeholder]').prop('hidden', true);
        $player.find('[data-player-title]').text(folder + ' · ' + name);

        const position = status.image_number + ' / ' + status.total_images;
        const resolution = status.image_width + '×' + status.image_height;
        const switched = new Date(status.timestamp * 1000);
        const lang = document.documentElement.lang;
        const timeOptions = { hourCycle: 'h23' };

        // A page has either the one-line summary or the detail list
        $player.find('[data-player-meta]')
            .text([position, resolution, switched.toLocaleTimeString(lang, timeOptions)].join(' · '));
        $player.find('[data-player-position]').text(position);
        $player.find('[data-player-resolution]').text(resolution);
        $player.find('[data-player-statusline]').text(ui.t(status.statusline ? 'Yes' : 'No'));
        $player.find('[data-player-switched]').text(switched.toLocaleTimeString(lang, timeOptions));
    }

    function describeOutlook({ current, next }) {
        const upcoming = next && (next.end
            ? ui.t('OutlookNextUntil', next.name, next.start, next.end)
            : ui.t('OutlookNext', next.name, next.start));
        if (!current) {
            return upcoming || ui.t('NoUpcomingSlideshow');
        }
        const ending = current.end ? ui.t('OutlookEnds', current.end) : ui.t('NoPlannedEnd');
        return [ui.t('OutlookNow', current.name), ending, upcoming].filter(Boolean).join(' · ');
    }

    async function loadOutlook() {
        const request = ++outlookRequest;
        let outlook;
        try {
            const response = await fetch('/slide/outlook');
            if (!response.ok) {
                throw new Error(response.statusText);
            }
            outlook = await response.json();
        } catch (error) {
            console.error('Failed to load the slideshow outlook:', error);
        }
        // A newer request wins over a slower, older one
        if (request !== outlookRequest) {
            return;
        }
        if (!outlook) {
            $outlook.prop('hidden', true);
            return;
        }
        $outlook.text(describeOutlook(outlook)).prop('hidden', false);
    }

    async function start() {
        // Lets the slideshow page save pending settings and pick a duration first
        const request = new CustomEvent('player:start', { cancelable: true });
        if (!player.dispatchEvent(request)) {
            return;
        }
        if (player.dataset.hasFolders !== 'true') {
            ui.toast(ui.t('SelectDirectoryFirst'), true);
            return;
        }
        if (await ui.post('/slide/start')) {
            ui.toast(ui.t('SlideshowStarted'));
        }
    }

    $player.on('click', '[data-player-action]', function() {
        const action = this.dataset.playerAction;
        if (action === 'toggle') {
            if (state.active) {
                ui.post('/slide/pause');
            } else {
                start();
            }
            return;
        }
        ui.post('/slide/' + action);
    });

    const source = new EventSource('/slide/status/stream');
    source.onmessage = (event) => {
        state = JSON.parse(event.data);
        render();
        if (state.active !== outlookActive) {
            outlookActive = state.active;
            loadOutlook();
        }
    };
    // Catches schedules applied elsewhere and the change of day
    setInterval(loadOutlook, 30000);
    window.addEventListener('beforeunload', () => {
        source.close();
        clearTimeout(previewTimer);
    });
})();
