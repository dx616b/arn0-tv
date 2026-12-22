/*
 * Console / HDMI helpers shared by Home (Options while rearranging, Add console tile).
 * Prefs still live in Home.setInputs — there is no Settings → Consoles page.
 */
(function () {
    'use strict';

    var LOGOS = [
        { key: 'hdmi', label: 'HDMI' },
        { key: 'hdmi1', label: 'HDMI 1' },
        { key: 'hdmi2', label: 'HDMI 2' },
        { key: 'hdmi3', label: 'HDMI 3' },
        { key: 'hdmi4', label: 'HDMI 4' },
        { key: 'usb', label: 'USB drive' },
        { key: 'playstation', label: 'PlayStation' },
        { key: 'xbox', label: 'Xbox' },
        { key: 'switch', label: 'Nintendo Switch' },
        { key: 'steamdeck', label: 'Steam Deck' },
        { key: 'steam', label: 'Steam' },
        { key: 'nvidia', label: 'NVIDIA Shield' },
        { key: 'appletv', label: 'Apple TV' },
        { key: 'chromecast', label: 'Chromecast' },
        { key: 'raspberrypi', label: 'Raspberry Pi' },
        { key: 'pc', label: 'PC' },
        { key: '', label: 'None' }
    ];

    var METHODS = [
        { key: 'switch+viewer', label: 'TV input', hint: 'Game Mode works' },
        { key: 'inapp', label: 'Inside the launcher', hint: 'Back returns here' }
    ];

    function methodOf(input) {
        var key = input.method || window.LAUNCHER_CONFIG.inputMethod;
        return METHODS.find(function (m) { return m.key === key; }) || METHODS[0];
    }

    function logoOf(input) {
        return LOGOS.find(function (l) { return l.key === (input.brand || ''); })
            || LOGOS.find(function (l) { return l.key === ''; });
    }

    function colorOf(input) {
        return findConsoleColor(input.color);
    }

    function logoMini(logo, input) {
        if (!logo.key) {
            var empty = document.createElement('div');
            empty.className = 'mini';
            var tile = document.createElement('div');
            tile.className = 'tile';
            tile.style.background = 'rgba(255,255,255,0.12)';
            empty.appendChild(tile);
            return empty;
        }
        var brand = findBrand(logo.key);
        if (!brand) return null;
        return Home.miniTile({
            label: logo.label,
            brand: {
                key: brand.key,
                bg: consoleTileBg(input || {}, brand.bg),
                fg: brand.fg,
                mark: brand.mark,
                text: brand.text,
                pad: brand.pad
            }
        });
    }

    function colorMini(color, input) {
        var brand = findBrand((input && input.brand) || '') || { bg: '#2a2f3a', fg: '#fff' };
        var bg = color.key ? color.bg : brand.bg;
        var empty = document.createElement('div');
        empty.className = 'mini';
        var tile = document.createElement('div');
        tile.className = 'tile';
        tile.style.background = bg;
        empty.appendChild(tile);
        return empty;
    }

    // Logo / Color / Rename rows shared by console entries and USB slots.
    // c: current values; set(fn): applies fn to the stored copy; sub/reopen: menu navigation.
    function logoOption(c, set, sub, reopen) {
        return {
            label: 'Logo',
            value: logoOf(c).label,
            run: function () {
                sub('Logo', LOGOS.map(function (logo) {
                    return {
                        label: logo.label,
                        checked: logo.key === (c.brand || ''),
                        mini: logoMini(logo, c),
                        run: function () {
                            set(function (t) { t.brand = logo.key; });
                            reopen();
                        }
                    };
                }));
            }
        };
    }

    function iconPreview(icon) {
        var tile = document.createElement('div');
        tile.className = 'menu-icon';
        tile.style.background = 'linear-gradient(135deg,#263449,#475569)';
        var svg = window.IconProvider && window.IconProvider.element ? window.IconProvider.element(icon) : null;
        if (svg) tile.appendChild(svg);
        return tile;
    }

    function iconOption(c, set, sub, reopen) {
        var selected = c.customIcon && c.customIcon.provider === 'iconify'
            ? c.customIcon.prefix + ':' + c.customIcon.name : 'Built-in';
        return {
            label: 'Search external logos',
            value: selected,
            run: function () {
                SettingsCore.rename('', function (query) {
                    query = String(query || '').trim();
                    if (!query || !window.IconProvider) return;
                    window.IconProvider.search(query).then(function (icons) {
                        if (!icons.length) {
                            UI.toast('No icons found');
                            return;
                        }
                        var previewTimer = null;
                        var previewToken = 0;
                        var choices = icons.map(function (icon) {
                            var choice = { custom: null, request: null, preview: iconPreview(null) };
                            function load() {
                                if (choice.custom) return Promise.resolve(choice.custom);
                                if (choice.request) return choice.request;
                                choice.request = window.IconProvider.fetchSvg(icon).then(function (custom) {
                                    choice.custom = custom;
                                    choice.request = null;
                                    return custom;
                                }, function (e) {
                                    choice.request = null;
                                    throw e;
                                });
                                return choice.request;
                            }
                            function paintPreview(custom) {
                                choice.preview.innerHTML = '';
                                var svg = window.IconProvider.element(custom);
                                if (svg) choice.preview.appendChild(svg);
                            }
                            return {
                                label: icon.name,
                                value: icon.prefix,
                                icon: choice.preview,
                                focus: function () {
                                    var token = ++previewToken;
                                    if (previewTimer) clearTimeout(previewTimer);
                                    previewTimer = setTimeout(function () {
                                        load().then(function (custom) {
                                            if (token === previewToken) paintPreview(custom);
                                        }, function () { /* Keep the preview blank; selection can retry. */ });
                                    }, 250);
                                },
                                run: function () {
                                    if (previewTimer) clearTimeout(previewTimer);
                                    previewToken++;
                                    UI.busy(load()).then(function (custom) {
                                        set(function (t) { t.customIcon = custom; });
                                        reopen();
                                    }, function () {
                                        UI.toast('Could not load icon');
                                        reopen();
                                    });
                                }
                            };
                        });
                        sub('Choose icon', choices);
                    }, function () { UI.toast('Icon search unavailable'); });
                }, { maxLength: 40, title: 'Search external logos' });
            }
        };
    }

    function colorOption(c, set, sub, reopen) {
        return {
            label: 'Color',
            value: colorOf(c).label,
            run: function () {
                sub('Color', CONSOLE_COLORS.map(function (color) {
                    return {
                        label: color.label,
                        checked: color.key === (c.color || ''),
                        mini: colorMini(color, c),
                        run: function () {
                            set(function (t) {
                                if (color.key) t.color = color.key;
                                else delete t.color;
                            });
                            reopen();
                        }
                    };
                }));
            }
        };
    }

    // opts.followLogo: switch the logo to a matching preset (PlayStation, Xbox, …) when renamed.
    function renameOption(c, set, reopen, opts) {
        opts = opts || {};
        return {
            label: 'Rename',
            kind: 'action',
            run: function () {
                SettingsCore.rename(c.label, function (name) {
                    name = (name || '').slice(0, window.CONSOLE_NAME_MAX || 16);
                    set(function (t) {
                        t.label = name;
                        var key = opts.followLogo ? brandKeyFromLabel(name) : '';
                        if (key) t.brand = key;
                    });
                    reopen();
                }, { maxLength: window.CONSOLE_NAME_MAX || 16, title: (window.Home ? Home.shelfNoun() : 'Device') + ' name' });
            }
        };
    }

    function removeOption(c, sub, reopen, onRemove) {
        return {
            label: 'Remove',
            kind: 'danger',
            run: function () {
                sub('Remove ' + c.label + '?', [
                    { label: 'Cancel', kind: 'action', current: true, run: reopen },
                    { label: 'Remove', kind: 'danger', run: onRemove }
                ]);
            }
        };
    }

    // A USB shortcut's look (logo, colour) lives in prefs.usbSlots[port], shared by every place
    // that shows that port: Consoles row, Quick picks and the automatic tiles. Its name is the drive's.
    // opts.onChange: re-render after an edit; opts.onRemove: adds a Remove row for this shortcut.
    function openUsbMenu(n, opts) {
        opts = opts || {};
        var prefs = Prefs.get();
        var stored = (prefs.usbSlots && prefs.usbSlots[n]) || {};
        var c = {
            label: Home.usbSlotLabel(n),
            brand: stored.brand === undefined ? 'usb' : stored.brand,
            color: stored.color,
            hideName: stored.hideName
        };
        var set = function (change) {
            if (!prefs.usbSlots) prefs.usbSlots = {};
            var next = Object.assign({}, prefs.usbSlots[n]);
            change(next);
            prefs.usbSlots[n] = next;
            Prefs.save();
            if (opts.onChange) opts.onChange();
        };
        var reopen = function () { openUsbMenu(n, opts); };
        var sub = function (title, options) { UI.menu(title, options, { onBack: reopen }); };
        var options = [
            logoOption(c, set, sub, reopen),
            colorOption(c, set, sub, reopen),
            {
                label: 'Show name',
                value: c.hideName ? 'Off' : 'On',
                kind: 'action',
                run: function () {
                    set(function (t) {
                        if (c.hideName) delete t.hideName;
                        else t.hideName = true;
                    });
                    reopen();
                }
            }
        ];
        if (opts.noName) options = options.filter(function (o) { return o.label !== 'Show name'; });
        if (opts.onRemove) options.push(removeOption(c, sub, reopen, opts.onRemove));
        options.push({ label: 'Cancel', kind: 'action' });
        UI.menu(c.label, options);
    }

    /*
     * opts.getList / opts.apply: edit a working copy (Home rearrange) instead of prefs.
     * opts.noMove: unused here (Home has ◀▶); kept so openMenu callers stay stable.
     */
    function editInputs(change, opts) {
        opts = opts || {};
        var source = opts.getList ? opts.getList() : Home.inputs();
        var list = source.map(function (i) { return Object.assign({}, i); });
        change(list);
        if (opts.apply) {
            opts.apply(list);
            return;
        }
        Home.setInputs(list);
    }

    function openMenu(i, opts) {
        opts = opts || {};
        var list = opts.getList ? opts.getList() : Home.inputs();
        var c = list[i];
        if (!c) return;
        var status = Home.hdmiStatus();
        var edit = function (change) { editInputs(change, opts); };
        var reopen = function () { openMenu(i, opts); };
        var set = function (change) { edit(function (l) { change(l[i]); }); };

        if (c.usb) {
            openUsbMenu(c.usb, {
                onChange: Home.render,
                onRemove: function () { edit(function (l) { l.splice(i, 1); }); }
            });
            return;
        }

        // Apps sharing the Consoles row only support Remove.
        if (c.app) {
            UI.menu(c.label || 'App', [
                {
                    label: 'Remove',
                    kind: 'danger',
                    run: function () { edit(function (l) { l.splice(i, 1); }); }
                },
                { label: 'Cancel', kind: 'action' }
            ]);
            return;
        }

        // Submenus: ◀ returns here; Back cancels the whole menu stack.
        function sub(title, options) {
            UI.menu(title, options, { onBack: reopen });
        }

        // Compact table for settings, then action rows underneath.
        var options = [
            {
                label: 'HDMI port',
                value: 'HDMI ' + c.hdmi + (status[c.hdmi] ? ' · on' : ''),
                run: function () {
                    sub('HDMI port', [1, 2, 3, 4].map(function (n) {
                        return {
                            label: 'HDMI ' + n,
                            value: status[n] ? 'Connected' : '',
                            checked: n === c.hdmi,
                            run: function () {
                                edit(function (l) { l[i].hdmi = n; });
                                reopen();
                            }
                        };
                    }));
                }
            },
            logoOption(c, set, sub, reopen),
            iconOption(c, set, sub, reopen),
            colorOption(c, set, sub, reopen),
            {
                label: 'Opens',
                value: methodOf(c).label,
                run: function () {
                    sub('Opens', METHODS.map(function (m) {
                        return {
                            label: m.label,
                            value: m.hint,
                            checked: m.key === methodOf(c).key,
                            run: function () {
                                edit(function (l) { l[i].method = m.key; });
                                reopen();
                            }
                        };
                    }));
                }
            },
            renameOption(c, set, reopen, { followLogo: true }),
            {
                label: 'Show name',
                value: c.hideName ? 'Off' : 'On',
                kind: 'action',
                run: function () {
                    edit(function (l) {
                        if (c.hideName) delete l[i].hideName;
                        else l[i].hideName = true;
                    });
                    reopen();
                }
            },
            {
                label: c.hidden ? 'Show on Home' : 'Hide from Home',
                kind: 'action',
                run: function () {
                    edit(function (l) { l[i].hidden = !c.hidden; });
                    // Still in the working list while rearranging — reopen with new label.
                    reopen();
                }
            },
            removeOption(c, sub, reopen, opts.onRemove || function () { edit(function (l) { l.splice(i, 1); }); }),
            { label: 'Cancel', kind: 'action' }
        ];
        if (opts.noName) options = options.filter(function (o) { return o.label !== 'Show name'; });
        if (opts.noHide) {
            options = options.filter(function (o) {
                return o.label !== 'Hide from Home' && o.label !== 'Show on Home';
            });
        }
        UI.menu(c.label, options);
    }

    function add(onDone) {
        var used = {};
        Home.inputs().forEach(function (i) { used[i.hdmi] = true; });
        var status = Home.hdmiStatus();
        var free = [1, 2, 3, 4].filter(function (n) { return !used[n]; });
        var ports = free.length ? free : [1, 2, 3, 4];

        function create(port) {
            editInputs(function (l) {
                l.push({ hdmi: port, label: window.Home ? Home.shelfNoun() : 'Device', brand: 'hdmi' + port });
            });
            var index = Home.inputs().length - 1;
            SettingsCore.rename(window.Home ? Home.shelfNoun() : 'Device', function (name) {
                editInputs(function (l) {
                    if (!l[index]) return;
                    var label = (name || ('HDMI ' + port)).slice(0, window.CONSOLE_NAME_MAX || 16);
                    l[index].label = label;
                    var key = brandKeyFromLabel(label);
                    if (key) l[index].brand = key;
                });
                if (onDone) onDone(index);
            }, { maxLength: window.CONSOLE_NAME_MAX || 16, title: (window.Home ? Home.shelfNoun() : 'Device') + ' name' });
        }

        if (ports.length === 1) {
            create(ports[0]);
            return;
        }
        UI.menu('HDMI port', ports.map(function (n) {
            return {
                label: 'HDMI ' + n,
                value: status[n] ? 'Connected' : '',
                run: function () { create(n); }
            };
        }).concat([{ label: 'Cancel', kind: 'action' }]));
    }

    window.SettingsConsoles = {
        openMenu: openMenu,
        openUsbMenu: openUsbMenu,
        add: add
    };
})();
