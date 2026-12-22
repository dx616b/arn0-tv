/*
 * Settings → Help: a short in-app guide. Two views — a topic list (help) and the topic's
 * text (help-detail), styled like Lab's scrollable log but with no actions, just prose.
 */
(function () {
    'use strict';

    var $ = UI.$;
    var el = UI.el;
    var KEY = UI.KEY;

    var TOPICS = [
        {
            title: 'Home screen',
            body: [
                'Home has a top bar for the clock, weather, and music controls. Hold ▲ on Home to open Settings; tap ▲ to navigate. Below are the ' +
                    'Apps row and an optional lower shelf.',
                'Settings → Home & Appearance → Apps row hides or restores Apps. When hidden, Clock and Weather move down ' +
                    'while the lower shelf stays put. Shelf labels hides the shelf headings without moving either row.',
                'Use Settings → Home & Appearance → Lower shelf to show {shelf}, Quick picks, or no lower shelf.',
                'Hold OK on an app, external device, or Quick pick to pick it up. Use ◀▶ to move it, then OK or Back ' +
                    'to place it. ▼ removes it from Home. ▲ moves an app or external device to the other row; for external devices it ' +
                    'also opens options such as rename, logo, HDMI port, and remove. The + tile on the {shelf} row ' +
                    'adds an external device or an app, and Quick picks ends with an All apps tile.',
                'Removing an app from Home only removes its Home tile; it remains installed and available in ' +
                    'All apps. Removing an external device or Quick pick removes that shortcut. External devices can be added ' +
                    'again in Settings → Home & Appearance → {shelf}; Quick picks can be added again from the + tile.',
                'Hold OK on an app in All apps to add it to Home instead of launching it. The last All apps tile opens ' +
                    'Show hidden apps; hold OK on an app there to keep it in All apps, or hold again to remove that choice. ' +
                    'These choices use exact app IDs, so versions stay separate and removed apps disappear on Refresh.'
            ]
        },
        {
            title: 'Quick picks',
            body: [
                'Quick picks is a shelf for shortcuts you choose. It can contain apps, external devices, radio ' +
                    'stations, playlists, or wallpaper actions.',
                'Add a shortcut from the + tile on Home, or choose Settings → Home & Appearance → Quick picks → Add ' +
                    'shortcut. Pick a shortcut type, then choose the app, station, playlist, external device, or ' +
                    'background action it should open.',
                'Radio shortcuts can open a Radio Browser station, a SomaFM channel, or one of your custom URLs. ' +
                    '“Your list · all streams” steps through your custom URLs when you press Next.',
                'External device shortcuts use an external device already in Settings → Home & Appearance → {shelf}, or let you add one ' +
                    'without leaving the picker.',
                'Wallpaper shortcuts can select Photo, Off, or a specific Live provider. A provider shortcut ' +
                    'shows a thumbnail after its first photo is cached.',
                'TV Settings, Screen saver, and Samsung Home are available as one-tap shortcuts. TV Settings ' +
                    'opens the TV’s settings; Back exits the screen saver; Samsung Home opens Smart Hub.',
                'On Home, hold OK to pick up a shortcut, use ◀▶ to move it, then press OK or Back to place it. ' +
                    '▼ removes it.',
                'In Settings → Home & Appearance → Quick picks, tap OK to remove a shortcut. Hold OK, then use ▲▼ to ' +
                    'reorder the list.',
                'The shelf supports up to 23 shortcuts and scrolls horizontally.'
            ]
        },
        {
            title: 'External devices (HDMI)',
            body: [
                'External devices are things plugged into your TV, such as a game console, streaming box, or USB drive. ' +
                    'Add them to Home for one-click access. The shelf name ({shelf}) can be changed in Settings.',
                'Add an external device from the + tile on the {shelf} shelf or from Quick picks → {device} → Add ' +
                    'new device. Choose an HDMI port, a name, and a brand for its tile artwork.',
                'Hold OK on an external device tile, then press ▲ to open its options. You can change its HDMI port, ' +
                    'logo, color, name, or what happens when you open it.',
                'The Opens setting either switches the TV to that HDMI input or keeps you inside Arn0+. ' +
                    'In-app mode is useful for a media box you access through an app; Back returns to Home.',
                'External device shortcuts can also live on the Quick picks shelf. Manage all external devices from ' +
                    'Settings → Home & Appearance → {shelf}, no matter which lower shelf is active.',
                'In the external device list, tap OK for options or hold OK and use ▲▼ to reorder. An external device used as ' +
                    'a Quick pick has the same options menu.'
            ]
        },
        {
            title: 'Live backgrounds',
            body: [
                'Open Settings → Background & Screen saver → Background to choose Off, Photo, or Live. Photo holds a ' +
                    'still; Live picks new images online. Saved photos can also be rotated.',
                'Live sources include Bing, NASA APOD, Wikimedia Picture of the Day, Wallhaven (SFW), ' +
                    'Unsplash, and Immich. Unsplash needs an Access Key; Immich needs a shared album link.',
                'Choose one Live source, or turn on Mix and select several. Mix rotates among the selected ' +
                    'sources without using the same source twice in a row.',
                'Wallhaven can use several topics at once. Results carry their topic: adding a topic keeps selected-topic pictures and ' +
                    'fetches the new one; removing or replacing topics drops pictures no longer selected. Unsplash can use a collection. ' +
                    'Portrait photos can be skipped or allowed.',
                'Pin a Live photo to keep it available offline. From the screen saver, hold OK and choose ' +
                    'Keep this picture. You can also pin one from Background settings.',
                'Wallpaper dimming has Off, Light, Medium, and Strong levels. It darkens the Home wallpaper, ' +
                    'not the menus or tiles.',
                'A Quick pick can open a specific Live provider or switch to the current Live mode.'
            ]
        },
        {
            title: 'Music & Radio',
            body: [
                'Settings → Music & Radio → Music offers online Radio (Radio Browser, SomaFM, or your own stream URLs) or ' +
                    'your Navidrome / Subsonic library. Radio needs no server; a library can play random ' +
                    'tracks or a chosen playlist.',
                'Radio Browser offers Popular, Genres, Countries, Tags, Search, and Recently browsed. Genres browses the full directory without changing saved tag selections. Inside Radio Browser, toggle tags in the list, then Show stations to mix matches from any selected tag. Any tag clears the filter; ＋ Add tag saves your own. Lists load 50 results at a time; ' +
                    'only compatible HTTPS MP3/AAC streams are listed. Hold ▶ on a station to save a favourite.',
                'A ⚠ beside a station marks a recent failed playback attempt. Select it to retry; successful playback clears ' +
                    'the sign. No background stream checks are performed.',
                'SomaFM can show the current song and artist on Home and the screen saver. Other stations keep their station ' +
                    'name when song information is unavailable. Old Radio Record entries stay saved but cannot play.',
                'On the Music page, go to Radio → Your list → Add custom stream URL. Use a ' +
                    'direct audio-stream address, not a web page, YouTube link, or playlist file.',
                'The Home controls and music Quick picks use the same Music settings. Quick picks can start ' +
                    'a radio station, SomaFM channel, Navidrome random tracks, a playlist, or your full custom-stream list.',
                'On Home, the music controls and track text stay together as one group. The group is centered ' +
                    'when the text is short, expands into available space as it grows, and scrolls the text ' +
                    'only when it no longer fits. Highlighting the controls keeps the current scroll position.'
            ]
        },
        {
            title: 'Screen saver',
            body: [
                'Settings → Background & Screen saver → Screen saver controls when it starts, how often photos change, when the display ' +
                    'goes dark, the clock, and the photo drift and blur fill.',
                'The clock drifts sideways with the pictures while Drift is On, so it never sits in one place. Clock chooses whether it ' +
                    'fades out a few seconds after the text or stays until the screen goes dark.',
                'Keep TV screen saver away is for Samsung OLED TVs, whose own burn-in saver starts after about two minutes and ' +
                    'interrupts this one. While this saver shows pictures it asks the TV to hold its saver off and plays a hidden, ' +
                    'silent black clip; both stop when this saver closes or goes black. It is off by default, and the TV\u2019s saver ' +
                    'still wins unless Start after is shortened to a minute or two (Custom\u2026).',
                'A quick key press acts immediately: ◀▶ changes the photo, ▲▼ changes the music, OK pauses ' +
                    'or resumes the slideshow and music together, and Back exits.',
                'Hold OK to open Pictures, Music, and Close. Pictures contains source, rotation, keep, and exclude options; ' +
                    'Music contains source/list choices, an on-demand Navidrome playlist browser, and favourite/unfavourite for the current radio station. ' +
                    'Playlists use the same paged pop-up list as Add shortcut; Left or Back returns to Music. Holding an arrow no longer opens menus.',
                'In a menu, use ▲▼ to move, OK or ▶ to select, and ◀ or Back to return. Menus close after ' +
                    'a short idle period.',
                'After the screen fades to black or its hints fade away, the first key press wakes the text. ' +
                    'Press again to perform that key’s action.'
            ]
        },
        {
            title: 'Appearance & Weather',
            body: [
                'Settings → Home & Appearance → Appearance controls the Home clock, tile layout, and overall look. Choose a ' +
                    '12- or 24-hour clock, show or hide the date, pick a date language, and choose a font.',
                'Show clock affects both Home and the screen saver. Home clock size and position affect ' +
                    'Home only. Position moves the clock block left, center, or right; the clock remains ' +
                    'centered inside its selected block.',
                'Header plate turns the translucent background behind the Home header on ' +
                    'or off. Tile size, one or two Home rows, focus style, app-name visibility, and Icon ' +
                    'background are also configurable. Compact tiles fit more apps and enable the second row.',
                'Settings → Home & Appearance → Weather sets a place automatically or by search, and chooses °C or °F. Its ' +
                    'forecast can appear on Home and the screen saver.',
                'The clock follows the Weather place’s time zone by default. In Home & Appearance → Clock → Time ' +
                    'zone, choose Automatic or a fixed UTC offset. Daylight saving adds one hour to a fixed ' +
                    'offset; named time zones handle daylight saving automatically.',
                'Sync with internet corrects a TV clock that has drifted or is inaccurate. It checks an ' +
                    'internet time service over HTTPS; the selected time zone still controls how that time ' +
                    'is displayed.'
            ]
        },
        {
            title: 'System',
            body: [
                'Turn on Home & Appearance → Top Home layout → Resource usage to show a compact icon stack at the right of the header ' +
                    'on Home. CPU is the percentage across all cores; 100% means the whole TV is busy, not just one core or the launcher. ' +
                    'Memory shows available RAM as a number; low and critical readings are highlighted. Storage shows free space only.',
                'Home reads aggregate CPU and RAM through the local companion, and uses its /opt free-space reading when the service supports it; ' +
                    'Tizen fills any unavailable memory/storage reading. These Home readings do not poll Vetro. ' +
                    'N/A appears if total CPU cannot be read; it is not guessed from a single-core reading.',
                'Advanced → Lab includes platform API inventory and render/environment probes in normal installs. They run only ' +
                    'when selected; render benchmarks briefly display a test scene. Results appear in the Lab log. Review model/firmware ' +
                    'details before sharing logs. Experimental power controls are not included in release builds.',
                'Resource details reads core CPU, RAM, swap, storage, network and system counters from Arn0+’s local companion. ' +
                    'These readings do not need Vetro or the Shard. Top app rankings use the local process scan by default; you can ' +
                    'optionally select Vetro for app attribution, with a local fallback if Vetro is unavailable.',
                'Settings → System → Resource details shows per-core CPU, used RAM, swap/ZRAM, storage, network rates, load average, uptime ' +
                    'and any available maximum CPU frequency/temperature readings. Toggle Vetro rankings on or off before starting live updates. ' +
                    'Start live samples every 5 seconds; Stop live pauses. Some readings, such as network rates and per-core percentages, appear after a second sample. ' +
                    'Settings → System → Vetro integration controls the shared Vetro switch, port and end-to-end screen-off test; Screen off and app attribution remain separate feature choices.'
            ]
        }
    ];

    function openTopic(i) {
        var topic = TOPICS[i];
        if (!topic) return;
        $('help-detail-title').textContent = topic.title;
        var body = $('help-detail-body');
        body.innerHTML = '';
        var shelf = window.Home && Home.shelfLabel ? Home.shelfLabel() : 'Devices';
        topic.body.forEach(function (p) {
            body.appendChild(el('p', 'help-detail-p', p.replace(/\{shelf\}/g, shelf).replace(/\{device\}/g, window.Home && Home.shelfNoun ? Home.shelfNoun() : 'Device')));
        });
        body.scrollTop = 0;
        UI.show('help-detail');
    }

    function topicEntries() {
        var entries = TOPICS.map(function (topic, i) {
            return { label: topic.title, run: function () { openTopic(i); } };
        });
        entries.unshift({ label: 'Start guided tour', run: function () { Guide.start(0); } });
        return entries;
    }

    function register() {
        SettingsCore.registerList('help', topicEntries, function () {
            return [['OK / \u25b6', 'Open'], ['\u25c0', 'Back']];
        });

        UI.register('help-detail', {
            el: $('help-detail'),
            wrap: true,
            rows: function () { return [[$('help-detail-body')]]; },
            onFocus: function () { UI.refreshHints(); },
            onKey: function (k) {
                var body = $('help-detail-body');
                if (k === KEY.LEFT) { UI.back(); return true; }
                if (k === KEY.UP) {
                    body.scrollTop = Math.max(0, body.scrollTop - 56);
                    if (window.Sound) Sound.play('move');
                    return true;
                }
                if (k === KEY.DOWN) {
                    var max = Math.max(0, body.scrollHeight - body.clientHeight);
                    body.scrollTop = Math.min(max, body.scrollTop + 56);
                    if (window.Sound) Sound.play(body.scrollTop >= max ? 'edge' : 'move');
                    return true;
                }
                return false;
            },
            hints: function () { return [['\u25b2\u25bc', 'Scroll'], ['\u25c0', 'Help']]; }
        });
    }

    window.SettingsHelp = { register: register };
})();
