(() => {
    'use strict';

    const existing = JSON.parse(document.currentScript.dataset.folders);

    $('#fcreatedir, #fnewdir').on('input', function() {
        this.setCustomValidity(existing.includes(this.value) ? ui.t('DirectoryRenameDuplicate') : '');
        this.reportValidity();
    });

    $('[data-rename]').on('click', function() {
        const name = this.dataset.rename;
        $('#folddir').val(name);
        $('#fnewdir').val(name)[0].setCustomValidity(ui.t('DirectoryRenameDuplicate'));
        bootstrap.Modal.getOrCreateInstance('#rename-modal').show();
    });

    $('#rename-modal').on('shown.bs.modal', () => $('#fnewdir').trigger('focus').trigger('select'));
})();
