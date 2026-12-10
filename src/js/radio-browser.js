/* Radio Browser: on-demand directory browsing, not a full catalogue download.
 * Public API: https://docs.radio-browser.info/ . Station IDs and stream snapshots survive reloads.
 */
(function () {
    'use strict';
    var SERVERS = ['https://de1.api.radio-browser.info', 'https://fi1.api.radio-browser.info',
        'https://de2.api.radio-browser.info'];
    var CACHE_KEY = 'arn0.radio-browser.v1';
    var PAGE_SIZE = 50;
    var PRESET_TAGS = ['ambient', 'chillout', 'jazz'];
    var MIX_TAGS_PER_PAGE = 5;
    var mixState = null;

    function normalizeTags(tags) {
        var seen = Object.create(null);
        return (Array.isArray(tags) ? tags : []).filter(function (tag) {
            return typeof tag === 'string';
        }).map(function (tag) { return tag.trim().toLowerCase().replace(/\s+/g, ' '); }).filter(function (tag) {
            if (!tag || tag.length > 80 || tag.indexOf(',') >= 0 || seen[tag]) return false;
            seen[tag] = true;
            return true;
        });
    }

    function selectedTags() { return normalizeTags(Prefs.get().music.radioTags); }
    function customTags() { return normalizeTags(Prefs.get().music.radioCustomTags); }

    function setTags(tags) {
        Prefs.get().music.radioTags = normalizeTags(tags);
        Prefs.save();
    }

    function toggleTag(tag) {
        var normalized = normalizeTags([tag])[0];
        if (!normalized) return false;
        var tags = selectedTags();
        if (tags.indexOf(normalized) >= 0) setTags(tags.filter(function (value) { return value !== normalized; }));
        else {
            setTags(tags.concat([normalized]));
        }
        return true;
    }

    function addTag(tag) {
        var normalized = normalizeTags([tag])[0];
        if (!normalized) return false;
        var tags = selectedTags();
        var custom = customTags();
        if (PRESET_TAGS.indexOf(normalized) < 0 && custom.indexOf(normalized) < 0) {
            Prefs.get().music.radioCustomTags = custom.concat([normalized]);
        }
        setTags(tags.concat([normalized]));
        return true;
    }

    function removeCustomTag(tag) {
        Prefs.get().music.radioCustomTags = customTags().filter(function (value) { return value !== tag; });
        setTags(selectedTags().filter(function (value) { return value !== tag; }));
    }
    var MAX_STATIONS = 200;
    var mirror = 0;
    var pool = null;
    var pending = Object.create(null);
    var healthCache = Object.create(null);
    var healthPending = Object.create(null);
    var pageCache = [];
    var clicked = Object.create(null);
    var UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

    function streamUrl(value) {
        if (typeof value !== 'string' || value.length > 2000) return null;
        try {
            var url = new URL(value);
            if (url.protocol !== 'https:' || url.username || url.password || /\.(m3u8?|pls|asx)(\?|$)/i.test(url.pathname)) return null;
            return url.href;
        } catch (e) { return null; }
    }

    function savedStation(value) {
        if (!value || typeof value.id !== 'string' || !/^rb:/.test(value.id) || !UUID.test(value.id.slice(3))) return null;
        var urls = (Array.isArray(value.urls) ? value.urls : []).slice(0, 3).map(streamUrl).filter(function (url, i, all) {
            return url && all.indexOf(url) === i;
        });
        if (!urls.length || typeof value.title !== 'string' || !value.title.trim()) return null;
        return { id: value.id.toLowerCase(), title: value.title.trim().slice(0, 160),
            genre: String(value.genre || 'Radio').slice(0, 80), credit: 'Radio Browser', urls: urls,
            country: String(value.country || '').slice(0, 2).toUpperCase(),
            codec: String(value.codec || '').slice(0, 12),
            bitrate: isFinite(Number(value.bitrate)) ? Math.max(0, Math.min(10000, Number(value.bitrate))) : 0 };
    }

    function parseStations(list) {
        var seen = {};
        return (Array.isArray(list) ? list : []).slice(0, PAGE_SIZE).map(function (station) {
            if (!station || typeof station.stationuuid !== 'string' || !UUID.test(station.stationuuid) ||
                    (station.lastcheckok != null && Number(station.lastcheckok) !== 1) ||
                    Number(station.hls) === 1 || !/^(MP3|AAC\+?|AAC-LC|HE-AAC)$/i.test(station.codec || '')) return null;
            var urls = [streamUrl(station.url_resolved), streamUrl(station.url)].filter(function (url, i, all) {
                return url && all.indexOf(url) === i;
            });
            return savedStation({ id: 'rb:' + station.stationuuid, title: station.name,
                genre: String(station.tags || 'Radio').split(',').filter(Boolean).slice(0, 3).join(' · '),
                country: station.countrycode, codec: station.codec, bitrate: station.bitrate, urls: urls });
        }).filter(function (station) {
            if (!station || seen[station.id]) return false;
            seen[station.id] = true;
            return true;
        });
    }

    function current() {
        if (pool) return pool;
        pool = [];
        try {
            var saved = JSON.parse(localStorage.getItem(CACHE_KEY));
            pool = (Array.isArray(saved) ? saved : []).slice(0, MAX_STATIONS).map(savedStation).filter(Boolean);
        } catch (e) { /* unavailable/full storage must not break browsing */ }
        return pool;
    }

    function remember(list) {
        var seen = {};
        pool = (list || []).concat(current()).map(savedStation).filter(function (station) {
            if (!station || seen[station.id]) return false;
            seen[station.id] = true;
            return true;
        }).slice(0, MAX_STATIONS);
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(pool)); } catch (e) { /* optional cache */ }
    }

    function mirrorRequest(index, path) {
        var url = window.__TIZEN_MOCK__
            ? '/api/radio-browser?mirror=' + index + '&path=' + encodeURIComponent(path)
            : SERVERS[index] + path;
        return Http.xhrGet(url, null, false, 7000);
    }

    // An empty search is valid only if this mirror still has a catalogue. A recovering
    // server can return HTTP 200 / [] for everything, which must not pin us to that mirror.
    // Coalesce/cache this small check briefly for parallel tag searches; no polling timer.
    function mirrorHasCatalogue(index) {
        var cachedHealth = healthCache[index];
        if (cachedHealth && Date.now() - cachedHealth.at < 30000) return Promise.resolve(cachedHealth.ok);
        if (healthPending[index]) return healthPending[index];
        healthPending[index] = mirrorRequest(index, '/json/stats').then(function (stats) {
            if (!stats || typeof stats.stations !== 'number' || !isFinite(stats.stations) || stats.stations < 0) {
                throw new Error('invalid-server-stats');
            }
            var ok = stats.stations > 0;
            healthCache[index] = { at: Date.now(), ok: ok };
            delete healthPending[index];
            return ok;
        }, function (error) { delete healthPending[index]; throw error; }).catch(function (error) {
            delete healthPending[index];
            throw error;
        });
        return healthPending[index];
    }

    function api(path) {
        if (pending[path]) return pending[path];
        var tries = 0;
        var firstMirror = mirror;
        function attempt() {
            // Keep each request's retry order independent of simultaneous tag requests.
            var index = (firstMirror + tries) % SERVERS.length;
            return mirrorRequest(index, path).then(function (value) {
                if (path.indexOf('/json/url/') !== 0 && !Array.isArray(value)) throw new Error('Invalid directory response');
                if (Array.isArray(value) && !value.length) {
                    return mirrorHasCatalogue(index).then(function (healthy) {
                        if (!healthy) throw new Error('empty-catalogue');
                        return value;
                    });
                }
                return value;
            }).then(function (value) {
                mirror = index;
                return value;
            }).catch(function (error) {
                if (window.DevLog) DevLog.log('Radio Browser: mirror ' + (index + 1) + ' unavailable' +
                    (error && error.message === 'empty-catalogue' ? ' (empty catalogue)' : ''));
                if (++tries >= SERVERS.length) throw error;
                return attempt();
            });
        }
        pending[path] = attempt().then(function (value) {
            delete pending[path];
            return value;
        }, function (error) { delete pending[path]; throw error; });
        return pending[path];
    }

    function cached(path, normalize) {
        var hit = pageCache.find(function (entry) { return entry.path === path && Date.now() - entry.at < 10 * 60000; });
        if (hit) return Promise.resolve(hit.value);
        return api(path).then(function (value) {
            if (!Array.isArray(value)) throw new Error('Invalid directory response');
            value = normalize(value.slice(0, PAGE_SIZE));
            pageCache = pageCache.filter(function (entry) { return entry.path !== path; });
            pageCache.push({ path: path, at: Date.now(), value: value });
            if (pageCache.length > 8) pageCache.shift();
            return value;
        });
    }

    function searchPage(query, offset, limit) {
        var parts = ['hidebroken=true', 'is_https=true', 'order=votes', 'reverse=true',
            'limit=' + limit, 'offset=' + offset];
        if (query.name) parts.push('name=' + encodeURIComponent(String(query.name).slice(0, 120)));
        if (query.country) parts.push('countrycode=' + encodeURIComponent(String(query.country).slice(0, 2)));
        if (query.tag) parts.push('tagExact=true', 'tag=' + encodeURIComponent(String(query.tag).slice(0, 80)));
        return cached('/json/stations/search?' + parts.join('&'), function (raw) {
            raw = raw.slice(0, limit);
            return { stations: parseStations(raw), hasMore: raw.length >= limit && offset < 10000 };
        }).then(function (page) {
            remember(page.stations);
            return { stations: page.stations.slice(), offset: offset, hasMore: page.hasMore };
        });
    }

    // Match ANY selected tag, like the Wallhaven topic mix. Split one 50-result page
    // between tags rather than fetching 50 results per tag or downloading the catalogue.
    function search(query, offset) {
        query = query || {};
        offset = isFinite(Number(offset)) ? Math.max(0, Math.floor(Number(offset))) : 0;
        var tags = normalizeTags(query.tags || (query.tag ? [query.tag] : []));
        if (tags.length <= 1) {
            return searchPage({ name: query.name, country: query.country, tag: tags[0] }, Math.min(10000, offset), PAGE_SIZE);
        }
        // Users may save any number of tags. Rotate through small groups so a long list
        // never creates an unbounded request burst or zero-sized API pages.
        var groupCount = Math.ceil(tags.length / MIX_TAGS_PER_PAGE);
        var pageIndex = Math.floor(offset / PAGE_SIZE);
        var groupIndex = pageIndex % groupCount;
        var round = Math.floor(pageIndex / groupCount);
        var active = tags.slice(groupIndex * MIX_TAGS_PER_PAGE, (groupIndex + 1) * MIX_TAGS_PER_PAGE);
        var signature = JSON.stringify([tags, query.name || '', query.country || '']);
        if (!mixState || mixState.signature !== signature || Date.now() - mixState.at > 10 * 60000) {
            mixState = { signature: signature, at: Date.now(), groups: {}, lastPage: 0 };
        }
        var state = mixState;
        return Promise.all(active.map(function (tag, index) {
            var limit = Math.floor(PAGE_SIZE / active.length) + (index < PAGE_SIZE % active.length ? 1 : 0);
            return searchPage({ name: query.name, country: query.country, tag: tag }, Math.min(10000, round * limit), limit);
        })).then(function (pages) {
            var previous = state.groups[groupIndex];
            if (!previous || previous.round <= round) {
                state.groups[groupIndex] = { round: round, more: pages.some(function (page) { return page.hasMore; }) };
            }
            state.lastPage = Math.max(state.lastPage, pageIndex);
            var stations = [];
            var seen = Object.create(null);
            for (var i = 0; i < PAGE_SIZE; i++) {
                pages.forEach(function (page) {
                    var station = page.stations[i];
                    if (!station || seen[station.id]) return;
                    seen[station.id] = true;
                    stations.push(station);
                });
            }
            stations = stations.slice(0, PAGE_SIZE);
            remember(stations);
            return { stations: stations, offset: offset,
                hasMore: pageIndex < state.lastPage || Object.keys(state.groups).length < groupCount ||
                    Object.keys(state.groups).some(function (key) { return state.groups[key].more; }) };
        });
    }

    function categories(kind, offset) {
        offset = Math.max(0, Math.min(10000, Math.floor(Number(offset) || 0)));
        var path = '/json/' + (kind === 'countries' ? 'countries' : 'tags') +
            '?hidebroken=true&order=stationcount&reverse=true&limit=' + PAGE_SIZE + '&offset=' + offset;
        return cached(path, function (raw) {
            return { entries: raw.filter(function (entry) {
                return entry && typeof entry.name === 'string' && entry.name.trim() &&
                    (kind !== 'countries' || /^[A-Z]{2}$/.test(entry.iso_3166_1 || ''));
            }).map(function (entry) {
                return { name: entry.name.slice(0, 80), code: kind === 'countries' ? entry.iso_3166_1 : '',
                    count: isFinite(Number(entry.stationcount)) ? Math.max(0, Math.floor(Number(entry.stationcount))) : 0 };
            }), offset: offset, hasMore: raw.length >= PAGE_SIZE && offset < 10000 };
        });
    }

    function groupByGenre(list) {
        var groups = Object.create(null);
        (list || current()).forEach(function (station) {
            var name = station.genre || 'Radio';
            (groups[name] = groups[name] || []).push(station);
        });
        return Object.keys(groups).map(function (name) { return { genre: name, channels: groups[name] }; });
    }

    function countClick(id) {
        var uuid = String(id || '').replace(/^rb:/, '');
        if (!UUID.test(uuid) || (clicked[id] && Date.now() - clicked[id] < 5 * 60000)) return;
        if (Object.keys(clicked).length >= 64) clicked = Object.create(null);
        clicked[id] = Date.now();
        api('/json/url/' + uuid).catch(function () { /* statistics must never interrupt audio */ });
    }

    window.RadioBrowser = { PAGE_SIZE: PAGE_SIZE, PRESET_TAGS: PRESET_TAGS.slice(),
        normalizeTags: normalizeTags, selectedTags: selectedTags, customTags: customTags,
        setTags: setTags, toggleTag: toggleTag, addTag: addTag, removeCustomTag: removeCustomTag,
        parseStations: parseStations, savedStation: savedStation,
        streamUrl: streamUrl, current: current, remember: remember, search: search, categories: categories,
        groupByGenre: groupByGenre, countClick: countClick,
        refresh: function () { return search({}).then(function (page) { return page.stations; }); } };
})();
