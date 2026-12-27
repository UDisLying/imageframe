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

    function confirm({ title, text, danger }) {
        const element = document.getElementById('confirm-modal');
        const modal = bootstrap.Modal.getOrCreateInstance(element);
        $('#confirm-title').text(title);
        $('#confirm-text').text(text);
        $('#confirm-ok').attr('class', 'btn ' + (danger ? 'btn-danger' : 'btn-accent'));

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

    async function post(url, data) {
        try {
            const response = await fetch(url, { method: 'POST', body: new URLSearchParams(data) });
            if (!response.ok) {
                throw new Error(response.statusText);
            }
            return true;
        } catch (error) {
            console.error('Request failed:', url, error);
            toast(t('RequestFailed'), true);
            return false;
        }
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

    return { t, toast, confirm, post };
})();
