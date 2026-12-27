(() => {
    'use strict';

    const media = window.matchMedia('(prefers-color-scheme: dark)');

    // Without an explicit choice the theme follows the device
    function applyTheme() {
        const theme = localStorage.getItem('theme') || (media.matches ? 'dark' : 'light');
        document.documentElement.setAttribute('data-bs-theme', theme);
        document.querySelector('meta[name="theme-color"]')
            .setAttribute('content', theme === 'dark' ? '#101216' : '#f4f3f0');
    }

    applyTheme();
    media.addEventListener('change', applyTheme);

    document.addEventListener('click', (event) => {
        if (!event.target.closest('[data-theme-toggle]')) {
            return;
        }
        const current = document.documentElement.getAttribute('data-bs-theme');
        localStorage.setItem('theme', current === 'dark' ? 'light' : 'dark');
        applyTheme();
    });
})();
