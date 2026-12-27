(() => {
    'use strict';

    const MAX_WIDTH = 1920;
    const MAX_HEIGHT = 1080;
    const JPEG_QUALITY = 0.9;
    const MAX_ATTEMPTS = 3;
    const RETRY_DELAY = 1000;
    const REQUEST_TIMEOUT = 5 * 60 * 1000;

    async function shrinkImage(file) {
        try {
            const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
            try {
                const scale = Math.min(1, MAX_WIDTH / bitmap.width, MAX_HEIGHT / bitmap.height);
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(bitmap.width * scale));
                canvas.height = Math.max(1, Math.round(bitmap.height * scale));

                const context = canvas.getContext('2d');
                context.fillStyle = 'black';
                context.fillRect(0, 0, canvas.width, canvas.height);
                context.imageSmoothingQuality = 'high';
                context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

                const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
                const resized = bitmap.width > MAX_WIDTH || bitmap.height > MAX_HEIGHT;
                if (blob && (resized || blob.size < file.size)) {
                    return { data: blob, name: file.name.replace(/\.[^.]*$/, '') + '.jpg' };
                }
            } finally {
                bitmap.close();
            }
        } catch (error) {
            console.warn('Unable to resize, uploading the original:', file.name, error);
        }
        return { data: file, name: file.name };
    }

    function send(url, formData, onProgress) {
        return new Promise((resolve) => {
            const request = new XMLHttpRequest();
            try {
                request.open('POST', url);
                request.responseType = 'json';
                request.timeout = REQUEST_TIMEOUT;
                request.upload.onprogress = (event) => {
                    if (event.lengthComputable) {
                        onProgress(event.loaded / event.total);
                    }
                };
                request.onload = () => resolve({ status: request.status, body: request.response });
                request.onerror = request.ontimeout = request.onabort = () => resolve({ status: 0 });
                request.send(formData);
            } catch (error) {
                resolve({ status: 0 });
            }
        });
    }

    async function uploadImage(url, container, file, onStatus, onProgress) {
        onStatus(ui.t('UploadPreparing'));
        onProgress(0);
        const image = await shrinkImage(file);
        const formData = new FormData();
        formData.append('fdirn', container);
        formData.append('fimgn', image.data, image.name);

        for (let attempt = 1; ; attempt += 1) {
            const { status, body } = await send(url, formData, (fraction) => {
                onProgress(fraction);
                onStatus(fraction < 1
                    ? ui.t('UploadSending') + ' ' + Math.floor(fraction * 100) + '%'
                    : ui.t('UploadProcessing'));
            });

            if (status === 201) {
                onProgress(1);
                return null;
            }

            const retryable = status === 0 || status === 408 || status === 429 || status >= 500;
            if (!retryable || attempt >= MAX_ATTEMPTS) {
                if (status === 0) {
                    return ui.t('UploadNetworkError');
                }
                if (status === 413) {
                    return ui.t('UploadTooLarge');
                }
                return (body && body.error) || 'HTTP ' + status;
            }
            await new Promise((resolve) => setTimeout(resolve, attempt * RETRY_DELAY));
        }
    }

    window.uploadPhotos = async function(url, container, files, onStatus, onProgress, onFileProgress) {
        const failures = [];
        let completed = 0;

        for (const file of files) {
            const error = await uploadImage(
                url,
                container,
                file,
                (status) => onStatus(file, status),
                (fraction) => onFileProgress(file, fraction)
            );
            if (error) {
                failures.push({ file, error });
            } else {
                completed += 1;
            }
            onProgress(completed, files.length);
        }

        return failures;
    };
})();
