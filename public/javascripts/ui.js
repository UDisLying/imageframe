const ui = (() => {
    'use strict';

    const strings = JSON.parse(document.body.dataset.i18n);
    const t = (key, ...values) => values.reduce(
        (message, value) => message.replace('%s', value),
        strings[key] || key
    );

    function toast(message, isError) {
        const element = $('<div class="toast-message">').text(message).toggleClass('error', !!isError);
        $('#toasts').append(element);
        setTimeout(() => element.remove(), isError ? 5000 : 2500);
    }

    function confirm({ title, text, danger, confirmLabel }) {
        const element = document.getElementById('confirm-modal');
        const modal = bootstrap.Modal.getOrCreateInstance(element);
        $('#confirm-title').text(title);
        $('#confirm-text').text(text);
        $('#confirm-ok').attr('class', 'btn ' + (danger ? 'btn-danger' : 'btn-accent'));
        $('#confirm-ok').text(confirmLabel || t('Yes'));

        return new Promise((resolve) => {
            let accepted = false;
            $('#confirm-ok').off('click').on('click', () => {
                accepted = true;
                modal.hide();
            });
            $(element).one('hidden.bs.modal', () => resolve(accepted));
            modal.show();
        });
    }

    async function send(url, options) {
        let message;
        try {
            const response = await fetch(url, options);
            if (response.ok) {
                return true;
            }
            // Only some endpoints explain what went wrong
            message = (await response.json().catch(() => null))?.error;
            console.error('Request failed:', url, response.status);
        } catch (error) {
            console.error('Request failed:', url, error);
        }
        toast(message || t('RequestFailed'), true);
        return false;
    }

    function post(url, data) {
        const body = data instanceof FormData ? data : new URLSearchParams(data);
        return send(url, { method: 'POST', body });
    }

    function sendJson(method, url, data) {
        return send(url, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
    }

    // <form data-confirm="Question" data-confirm-title="Title" data-confirm-danger>
    $(document).on('submit', 'form[data-confirm]', async function(event) {
        event.preventDefault();
        const accepted = await confirm({
            title: this.dataset.confirmTitle,
            text: this.dataset.confirm,
            danger: this.hasAttribute('data-confirm-danger'),
        });
        if (accepted) {
            HTMLFormElement.prototype.submit.call(this);
        }
    });

    // Capture phase: typing in a folder search must not mark the surrounding form as changed
    function filterFolders(event) {
        if (!event.target.matches('[data-folder-filter]')) {
            return;
        }
        event.stopPropagation();

        const query = event.target.value.trim().toLocaleLowerCase();
        const browser = event.target.closest('[data-folder-browser]');
        let matches = 0;
        browser.querySelectorAll('[data-folder-item]').forEach((item) => {
            item.hidden = !item.dataset.folderItem.toLocaleLowerCase().includes(query);
            matches += item.hidden ? 0 : 1;
        });
        browser.querySelector('[data-folder-none]').hidden = matches > 0;
    }
    document.addEventListener('input', filterFolders, true);
    document.addEventListener('change', filterFolders, true);

    // Enter would submit the surrounding form
    $(document).on('keydown', '[data-folder-filter]', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
        }
    });

    $(document).on('change', '.folder-picker input', function() {
        const browser = $(this).closest('[data-folder-browser]');
        browser.find('[data-folder-selected]').text(t('SelectedCount', browser.find('input:checked').length));
    });

    return { t, toast, confirm, post, sendJson };
})();
