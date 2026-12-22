/* Iconify-backed device icons. Selected SVGs are stored with the device so Home stays usable offline. */
(function () {
    'use strict';

    var API = (window.location && /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname))
        ? '/api/icons' : 'https://api.iconify.design';

    function cleanSvg(svg) {
        if (typeof svg !== 'string' || svg.indexOf('<svg') < 0) return '';
        return svg.replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
            .replace(/javascript\s*:/gi, '')
            .trim();
    }

    function search(query) {
        var url = API + '/search?query=' + encodeURIComponent(query);
        return Http.xhrGet(url).then(function (data) {
            return (data && Array.isArray(data.icons) ? data.icons : []).map(function (id) {
                var bits = String(id).split(':');
                return bits.length === 2 ? { prefix: bits[0], name: bits[1], id: id } : null;
            }).filter(Boolean);
        });
    }

    function fetchSvg(icon) {
        if (!icon || !icon.prefix || !icon.name) return Promise.reject(new Error('invalid icon'));
        var url = API === '/api/icons'
            ? API + '/svg?prefix=' + encodeURIComponent(icon.prefix) + '&name=' + encodeURIComponent(icon.name)
            : API + '/' + encodeURIComponent(icon.prefix) + '/' + encodeURIComponent(icon.name) + '.svg';
        return Http.xhrGet(url, null, true).then(function (svg) {
            svg = cleanSvg(svg);
            if (!svg) throw new Error('invalid icon SVG');
            return { provider: 'iconify', prefix: icon.prefix, name: icon.name, svg: svg };
        });
    }

    // Measures the artwork inside its viewBox: how much of it the artwork fills, and where its centre is.
    function measure(node) {
        var vb = (node.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
        if (vb.length !== 4 || !(vb[2] > 0) || !(vb[3] > 0)) return null;
        var probe = node.cloneNode(true);
        probe.setAttribute('width', '10');
        probe.setAttribute('height', '10');
        probe.style.cssText = 'position:absolute;left:-99px;visibility:hidden';
        document.body.appendChild(probe);
        var result = null;
        try {
            var b = probe.getBBox();
            if (b.width > 0 && b.height > 0) {
                result = {
                    vb: vb,
                    ratio: Math.min(b.width / vb[2], b.height / vb[3]),
                    dx: (b.x + b.width / 2) - (vb[0] + vb[2] / 2),
                    dy: (b.y + b.height / 2) - (vb[1] + vb[3] / 2)
                };
            }
        } catch (e) { result = null; }
        document.body.removeChild(probe);
        return result;
    }

    // Badges/circles fill their whole viewBox, so they look bigger than padded glyphs at the same box size.
    // Artwork that is off-centre inside its viewBox is shifted so it sits centred in the box.
    function normalize(node) {
        var m = measure(node);
        if (!m) return;
        if (Math.abs(m.dx) > m.vb[2] * 0.01 || Math.abs(m.dy) > m.vb[3] * 0.01) {
            node.setAttribute('viewBox', [m.vb[0] + m.dx, m.vb[1] + m.dy, m.vb[2], m.vb[3]].join(' '));
        }
        if (m.ratio >= 0.92) node.classList.add('custom-mark-round');
    }

    function element(icon) {
        if (!icon || icon.provider !== 'iconify') return null;
        var svg = cleanSvg(icon.svg);
        if (!svg) return null;
        var box = document.createElement('div');
        box.innerHTML = svg;
        var node = box.firstElementChild;
        if (!node || node.tagName.toLowerCase() !== 'svg') return null;
        node.classList.add('custom-mark');
        node.setAttribute('aria-hidden', 'true');
        normalize(node);
        return node;
    }

    window.IconProvider = { search: search, fetchSvg: fetchSvg, element: element };
})();
