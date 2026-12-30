(() => {
    'use strict';

    const METRICS_INTERVAL = 15000;
    const timeOptions = { hourCycle: 'h23' };
    let metricsTimer = null;
    let metricsInFlight = false;
    let logsLoaded = false;

    function formatNumber(value, decimals = 2) {
        if (value === null || value === undefined || value === '') {
            return '—';
        }
        const number = Number(value);
        return Number.isFinite(number)
            ? new Intl.NumberFormat(document.documentElement.lang, {
                minimumFractionDigits: decimals,
                maximumFractionDigits: decimals,
            }).format(number)
            : '—';
    }

    function setUsage(name, used, total) {
        const amount = Number(used);
        const capacity = Number(total);
        const percent = Number.isFinite(amount) && Number.isFinite(capacity) && capacity > 0
            ? Math.max(0, Math.min(100, Math.round(100 * amount / capacity)))
            : 0;
        const bar = $('#' + name + '-progress');
        bar.css('width', percent + '%')
            .attr('aria-valuenow', percent)
            .removeClass('is-warning is-critical')
            .addClass(percent >= 90 ? 'is-critical' : percent >= 75 ? 'is-warning' : '');
    }

    function fetchLogs() {
        const button = $('#refresh-logs');
        button.prop('disabled', true);
        $('#log-status').removeClass('is-error').text(ui.t('Loading'));

        $.getJSON('/logs').done((data) => {
            const entries = Array.isArray(data.logs) ? data.logs.filter((line) => line.trim()) : [];
            $('#logContainer').text(entries.length ? entries.join('\n') : ui.t('NoLogs'));
            $('#log-status').removeClass('is-error')
                .text(ui.t('LogsUpdated', new Date().toLocaleTimeString(undefined, timeOptions)));
            logsLoaded = true;
        }).fail((request, status, error) => {
            console.error('Error fetching system logs:', error);
            $('#log-status').addClass('is-error').text(ui.t('LogsUnavailable'));
            if (!logsLoaded) {
                $('#logContainer').text(ui.t('LogsUnavailable'));
            }
        }).always(() => button.prop('disabled', false));
    }

    function fetchMetrics() {
        if (metricsInFlight || document.hidden) {
            return;
        }
        clearTimeout(metricsTimer);
        metricsInFlight = true;
        $('#refresh-metrics').prop('disabled', true);
        $('#metrics-status').removeClass('is-error').text(ui.t('MetricsLoading'));

        $.getJSON('/system/metrics').done((data) => {
            const cpuLoad = Number(data.cpu.load);
            $('#cpu-load').text(formatNumber(cpuLoad) + ' %');
            setUsage('cpu', cpuLoad, 100);

            $('#memory-usage').text(
                formatNumber(data.memory.used) + ' / ' + formatNumber(data.memory.total) + ' GB'
            );
            setUsage('memory', data.memory.used, data.memory.total);

            $('#disk-usage').text(
                formatNumber(data.disk.used, 0) + ' / ' + formatNumber(data.disk.total, 0) + ' GB'
            );
            setUsage('disk', data.disk.used, data.disk.total);

            $('#network-download').text(formatNumber(data.network.download) + ' KB/s');
            $('#network-upload').text(formatNumber(data.network.upload) + ' KB/s');
            $('#network-ip').text(data.network.addr || '—');
            $('#temperature').text(data.temperature === 'N/A' ? '—' : formatNumber(data.temperature) + ' °C');
            $('#uptime').text(formatNumber(data.uptime, 1) + ' ' + ui.t('Hours'));
            $('#os-type').text([data.os.name, data.os.architecture].filter(Boolean).join(' ') || '—');
            $('#display-res').text(data.display.width && data.display.height
                ? data.display.width + '×' + data.display.height
                : '—');
            $('#metrics-status').removeClass('is-error')
                .text(ui.t('MetricsUpdated', new Date().toLocaleTimeString(undefined, timeOptions)));
        }).fail((request, status, error) => {
            console.error('Error fetching system metrics:', error);
            $('#metrics-status').addClass('is-error').text(ui.t('MetricsUnavailable'));
        }).always(() => {
            metricsInFlight = false;
            $('#refresh-metrics').prop('disabled', false);
            if (!document.hidden) {
                metricsTimer = setTimeout(fetchMetrics, METRICS_INTERVAL);
            }
        });
    }

    function setSoftwareStatus(state, message) {
        $('#software-status')
            .removeClass('is-checking is-current is-available is-unavailable')
            .addClass(state);
        $('#software-status-text').text(ui.t(message));
    }

    function fetchLatestVersion() {
        const button = $('#update-software');
        button.prop('disabled', true);

        $.getJSON('/system/latest-version').done((data) => {
            const version = typeof data.version === 'string' ? data.version : '';
            const current = $('#current-version').text().trim();
            const updateAvailable = version && version !== current;
            $('#latest-version').text(version || '—');

            if (!version) {
                setSoftwareStatus('is-unavailable', 'VersionCheckFailed');
            } else if (updateAvailable) {
                setSoftwareStatus('is-available', 'SoftwareUpdateAvailable');
            } else {
                setSoftwareStatus('is-current', 'SoftwareUpToDate');
            }

            button.prop('disabled', !updateAvailable)
                .toggleClass('btn-accent', !!updateAvailable)
                .toggleClass('btn-quiet', !updateAvailable);
        }).fail((request, status, error) => {
            console.error('Error checking for software updates:', error);
            $('#latest-version').text('—');
            setSoftwareStatus('is-unavailable', 'VersionCheckFailed');
            button.prop('disabled', true);
        });
    }

    $('#refresh-logs').on('click', fetchLogs);
    $('#refresh-metrics').on('click', fetchMetrics);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            clearTimeout(metricsTimer);
        } else {
            fetchMetrics();
        }
    });

    fetchLogs();
    fetchMetrics();
    fetchLatestVersion();
})();
