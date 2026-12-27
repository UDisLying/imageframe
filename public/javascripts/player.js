// Live "now showing" card with transport controls, used on the home and slideshow pages
(() => {
    'use strict';

    const player = document.querySelector('[data-player]');
    const $player = $(player);
    const $image = $player.find('[data-player-image]');
    let state = { active: false, status: {} };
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
            $player.find('[data-player-title], [data-player-meta]').prop('hidden', true);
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
            $player.find('[data-player-title], [data-player-meta]').prop('hidden', true);
            return;
        }

        clearTimeout(previewTimer);
        previewTimer = null;
        previewCapability = 'available';
        $player.find('[data-player-title], [data-player-meta]').prop('hidden', false);

        const [folder, name] = status.image_path.split('/').slice(-2);
        const url = '/image/view/' + encodeURIComponent(folder) + '/' + encodeURIComponent(name);
        if ($image.attr('src') !== url) {
            $image.attr('src', url);
        }
        $image.prop('hidden', false);
        $player.find('[data-player-placeholder]').prop('hidden', true);
        $player.find('[data-player-title]').text(folder + ' · ' + name);
        $player.find('[data-player-meta]').text([
            status.image_number + ' / ' + status.total_images,
            status.image_width + '×' + status.image_height,
            new Date(status.timestamp * 1000).toLocaleTimeString(document.documentElement.lang),
        ].join(' · '));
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
    };
    window.addEventListener('beforeunload', () => {
        source.close();
        clearTimeout(previewTimer);
    });
})();
