(() => {
    'use strict';

    const MAX_FILE_SIZE = 32 * 1024 * 1024;
    const FILE_PATTERN = /\.(jpe?g|png)$/i;

    const images = JSON.parse(document.getElementById('library').dataset.images);
    const grid = document.getElementById('photos');
    const selected = new Set();
    let folder = [new URLSearchParams(location.search).get('folder'), localStorage.getItem('folder')]
        .find((name) => name in images) || Object.keys(images)[0];
    let selecting = false;
    let viewer = null;
    let visibleImages = [];
    let queue = [];
    let retryFolder = null;
    let uploading = false;
    let uploadFailures = [];

    function updateSelection() {
        grid.querySelectorAll('.photo').forEach((photo) => {
            if (selecting) {
                photo.setAttribute('aria-pressed', selected.has(photo.dataset.name));
            } else {
                photo.removeAttribute('aria-pressed');
            }
        });
        $('#selection-count').text(ui.t('SelectedCount', selected.size));
        $('#delete-selected').prop('disabled', selected.size === 0);
    }

    function setSelecting(value) {
        selecting = value;
        selected.clear();
        grid.classList.toggle('selecting', value);
        $('#selection-bar').prop('hidden', !value);
        renderPhotos();
    }

    function renderPhotos() {
        const query = $('#photo-search').val().trim().toLocaleLowerCase();
        const sort = $('#photo-sort').val();
        visibleImages = images[folder].filter((image) => image.toLocaleLowerCase().includes(query));
        if (sort === 'name-asc' || sort === 'name-desc') {
            visibleImages.sort((first, second) => {
                const order = first.localeCompare(second, document.documentElement.lang, {
                    numeric: true,
                    sensitivity: 'base',
                });
                return sort === 'name-asc' ? order : -order;
            });
        }

        grid.replaceChildren(...visibleImages.map((image) => {
            const item = document.createElement('li');
            const button = $('<button type="button" class="photo">').attr('data-name', image)[0];
            const imagePath = '/image/view/' + encodeURIComponent(folder) + '/' + encodeURIComponent(image);
            $('<img loading="lazy">')
                .attr({
                    src: '/image/thumbnail/' + encodeURIComponent(folder) + '/' + encodeURIComponent(image),
                    'data-original': imagePath,
                    alt: image,
                })
                .appendTo(button);
            item.append(button);
            return item;
        }));

        const hasQuery = query.length > 0;
        $('#photo-count').text(hasQuery
            ? ui.t('PhotoSearchResults', visibleImages.length, images[folder].length)
            : ui.t('PhotoCount', images[folder].length));
        $('#photos-empty').prop('hidden', visibleImages.length > 0);
        $('#photos-empty-text').text(hasQuery ? ui.t('NoSearchResults') : ui.t('NoPhotos'));
        $('#select-mode').prop('hidden', selecting || visibleImages.length === 0);

        if (viewer) {
            viewer.destroy();
            viewer = null;
        }
        if (!selecting && visibleImages.length > 0) {
            viewer = new Viewer(grid, { navbar: false, url: 'data-original' });
        }
        updateSelection();
    }

    function showFolder(name) {
        folder = name;
        localStorage.setItem('folder', name);
        history.replaceState(null, '', '?folder=' + encodeURIComponent(name));

        $('#folder-chips .chip').each(function() {
            const active = this.dataset.folder === name;
            $(this).toggleClass('active', active).attr('aria-pressed', active);
        });

        $('#upload-target').text(ui.t('UploadInto', name));
        setSelecting(false);
    }

    function queueFiles(files) {
        const all = Array.from(files);
        queue = all.filter((file) => FILE_PATTERN.test(file.name) && file.size <= MAX_FILE_SIZE);
        uploadFailures = [];
        retryFolder = null;
        if (queue.length < all.length) {
            ui.toast(ui.t('FilesSkipped', all.length - queue.length), true);
        }
        $('#upload-queue').prop('hidden', queue.length === 0);
        $('#upload-status').text(ui.t('PhotoCount', queue.length));
        $('#upload-count, #upload-errors').empty().prop('hidden', true);
        $('#upload-start').prop('hidden', false);
        $('#upload-retry').prop('hidden', true);
    }

    function setUploading(value) {
        uploading = value;
        $('#upload-queue .progress').prop('hidden', !value);
        $('#upload-start, #upload-cancel, #file-input, #folder-chips .chip').prop('disabled', value);
        $('#upload-retry').prop('disabled', value);
    }

    function setProgress(percent) {
        $('#upload-progress').css('width', percent + '%').attr('aria-valuenow', percent);
    }

    async function refreshFolder(name) {
        try {
            const response = await fetch('/image/list/' + encodeURIComponent(name));
            if (!response.ok) {
                throw new Error(response.statusText);
            }
            images[name] = await response.json();
        } catch (error) {
            console.warn('Unable to refresh the folder:', name, error);
            return;
        }
        $('#folder-chips .chip').filter((_, chip) => chip.dataset.folder === name)
            .find('small').text(images[name].length);
        renderPhotos();
    }

    async function upload() {
        if (uploading || queue.length === 0) {
            return;
        }
        // A retry belongs to the folder of the failed attempt, even after browsing elsewhere
        if (retryFolder && retryFolder !== folder) {
            showFolder(retryFolder);
        }
        const target = folder;
        setUploading(true);
        setProgress(0);
        $('#upload-errors').empty().prop('hidden', true);
        $('#upload-start').prop('hidden', true);
        $('#upload-retry').prop('hidden', true);
        $('#upload-count').text('0 / ' + queue.length).prop('hidden', false);

        const files = queue;
        uploadFailures = await window.uploadPhotos(
            '/image/upload',
            target,
            files,
            (file, status) => $('#upload-status').text(file.name + ': ' + status),
            (done, total) => $('#upload-count').text(done + ' / ' + total),
            (file, fraction) => {
                setProgress(Math.floor(fraction * 100));
                if (fraction === 0) {
                    $('#upload-status').text(file.name + ': ' + ui.t('UploadPreparing'));
                }
            }
        );

        if (uploadFailures.length === 0) {
            uploading = false;
            location.reload();
            return;
        }
        if (uploadFailures.length < files.length) {
            await refreshFolder(target);
        }
        setUploading(false);

        retryFolder = target;
        queue = uploadFailures.map(({ file }) => file);
        $('#upload-status').text(ui.t('UploadFailed'));
        const list = document.getElementById('upload-errors');
        for (const { file, error } of uploadFailures) {
            const item = document.createElement('li');
            item.textContent = file.name + ': ' + error;
            list.append(item);
        }
        $(list).prop('hidden', false);
        $('#upload-retry').prop('hidden', false);
    }

    async function deleteSelected() {
        const accepted = await ui.confirm({
            title: ui.t('DeleteImages'),
            text: ui.t('ImagesDeleteConfirm') + ' (' + ui.t('SelectedCount', selected.size) + ')',
            danger: true,
        });
        if (!accepted) {
            return;
        }
        const form = document.getElementById('delete-form');
        const field = (name, value) => $('<input type="hidden">').attr('name', name).val(value)[0];
        form.replaceChildren(field('fdird', folder), ...Array.from(selected, (image) => field('fimgd', image)));
        form.submit();
    }

    $('#folder-chips').on('click', '.chip', function() {
        showFolder(this.dataset.folder);
    });

    $(grid).on('click', '.photo', function(event) {
        if (selecting) {
            const name = this.dataset.name;
            if (!selected.delete(name)) {
                selected.add(name);
            }
            updateSelection();
        } else if (event.target === this) {
            // Keyboard activation hits the button, pointer clicks reach the viewer through the image
            viewer.view(visibleImages.indexOf(this.dataset.name));
        }
    });

    $('#photo-search').on('input', renderPhotos);
    $('#photo-sort').on('change', renderPhotos);
    $('#select-mode').on('click', () => setSelecting(true));
    $('#select-cancel').on('click', () => setSelecting(false));
    $('#select-all').on('click', () => {
        visibleImages.forEach((image) => selected.add(image));
        updateSelection();
    });
    $('#delete-selected').on('click', deleteSelected);

    $('#file-input').on('change', function() {
        queueFiles(this.files);
        this.value = '';
    });
    $('#upload-start').on('click', upload);
    $('#upload-retry').on('click', upload);
    $('#upload-cancel').on('click', () => {
        if (!uploading) {
            queueFiles([]);
        }
    });

    // Accept drops anywhere on the page and keep the browser from opening the file
    const isFileDrag = (event) => event.dataTransfer.types.includes('Files');
    window.addEventListener('dragover', (event) => {
        if (isFileDrag(event)) {
            event.preventDefault();
            $('#dropzone').addClass('dragging');
        }
    });
    window.addEventListener('dragleave', (event) => {
        if (!event.relatedTarget) {
            $('#dropzone').removeClass('dragging');
        }
    });
    window.addEventListener('drop', (event) => {
        if (isFileDrag(event)) {
            event.preventDefault();
            $('#dropzone').removeClass('dragging');
            if (!uploading) {
                queueFiles(event.dataTransfer.files);
            }
        }
    });

    window.addEventListener('beforeunload', (event) => {
        if (uploading) {
            event.preventDefault();
        }
    });

    showFolder(folder);
})();
