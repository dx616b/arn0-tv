/* Start-up order: UI core, Settings views, then Home (which shows itself). */
(function () {
    'use strict';

    function fitPreview() {
        if (!window.__TIZEN_MOCK__) return;
        document.documentElement.classList.add('preview');
        var scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
        document.getElementById('stage').style.transform = 'scale(' + scale + ')';
    }

    fitPreview();
    window.addEventListener('resize', fitPreview);

    UI.init();
    Settings.init();
    Screensaver.init();
    Music.init();
    Guide.init();
    Home.init();
    // After Home has painted, so the first card is not competing with start-up work.
    setTimeout(Guide.maybeStart, 1500);
    // Weather after Home paints — avoids competing with Live wallpaper on cold start.
    setTimeout(function () {
        if (window.Weather) Weather.start();
    }, 900);

    // Preview only: open a screen directly, e.g. http://localhost:8080/#settings
    var view = location.hash.slice(1);
    if (window.__TIZEN_MOCK__ && view) {
        try {
            UI.show(view);
        } catch (e) {
            // Unknown screen name: stay on Home.
        }
    }
})();
