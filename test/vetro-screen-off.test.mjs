import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const ScreenOff = require('../src/service/vetro-screen-off.js');

function fakeVetro(onRun) {
    const seen = [];
    const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
            if (req.method === 'GET' && req.url === '/exec') {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ connected: true, agent: { connected: true, pid: 1, uid: 0 } }));
                return;
            }
            seen.push({ method: req.method, url: req.url, body });
            onRun(req, res, body);
        });
    });
    return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, seen, port: server.address().port })));
}

const run = port => new Promise(resolve => ScreenOff.run(port, resolve));
const status = port => new Promise(resolve => ScreenOff.status(port, resolve));
const reply = (res, code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };

test('it calls the Shard\'s off route with an empty POST and sends nothing else', async () => {
    const v = await fakeVetro((req, res) => reply(res, 200, { ok: true }));
    try {
        assert.equal(await run(v.port), null);
        assert.equal(v.seen.length, 1);
        assert.equal(v.seen[0].method, 'POST');
        assert.equal(v.seen[0].url, '/plugins/arn0-screen-off/api/off');
        assert.equal(v.seen[0].body, '', 'no command, no key: nothing in the body');
    } finally { v.server.close(); }
});

test('every answer from Vetro or the Shard has its own reason', async () => {
    const cases = [
        [404, { error: 'Not found' }, 'no-shard'],
        [503, { error: 'Plugin not running' }, 'shard-off'],
        [503, { ok: false, reason: 'agent-unavailable' }, 'agent-unavailable'],
        [502, { ok: false, reason: 'refused' }, 'vetro-refused'],
        [403, {}, 'vetro-http-403'],
        [200, { ok: false }, 'vetro-refused']
    ];
    for (const [code, body, expected] of cases) {
        const v = await fakeVetro((req, res) => reply(res, code, body));
        try { assert.equal(await run(v.port), expected, code + ' ' + JSON.stringify(body)); } finally { v.server.close(); }
    }
});

test('an agent that never answers does not hang the saver: it gives up after the timeout', async () => {
    const v = await fakeVetro(() => { /* never answers */ });
    const started = Date.now();
    try {
        assert.equal(await run(v.port), 'vetro-no-answer');
        const took = Date.now() - started;
        assert.ok(took >= ScreenOff.REQUEST_TIMEOUT_MS - 100 && took < ScreenOff.REQUEST_TIMEOUT_MS + 1500, 'took ' + took);
    } finally { v.server.closeAllConnections && v.server.closeAllConnections(); v.server.close(); }
});

test('no Vetro at all is reported, not thrown', async () => {
    assert.equal(await run(1999), 'vetro-not-found');
});

test('it needs no healthy root agent to find Vetro: only the instant status route is used', async () => {
    const hits = [];
    const server = http.createServer((req, res) => {
        hits.push(req.method + ' ' + req.url);
        if (req.url === '/exec' && req.method === 'GET') { res.end('{"connected":true,"agent":{}}'); return; }
        if (req.url === '/plugins/arn0-screen-off/api/off') { reply(res, 200, { ok: true }); return; }
        /* /monitor and anything else would hang, like Vetro with a stuck agent */
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        assert.equal(await run(server.address().port), null);
        assert.deepEqual(hits, ['GET /exec', 'POST /plugins/arn0-screen-off/api/off']);
    } finally { server.close(); }
});

test('a local server that is not Vetro never receives the Shard call', async () => {
    const hits = [];
    const server = http.createServer((req, res) => { hits.push(req.method + ' ' + req.url); res.end('{"hello":"world"}'); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        assert.equal(await run(server.address().port), 'vetro-not-found');
        assert.ok(hits.every(h => h === 'GET /exec'), hits.join());
    } finally { server.close(); }
});

test('status says where Vetro is, whether the agent is connected, and whether the Shard is ready, missing or off', async () => {
    for (const [code, body, expected] of [[200, { ok: true, version: '0.1.0' }, 'ready'], [404, {}, 'missing'], [503, { error: 'Plugin not running' }, 'off'], [500, {}, 'unknown']]) {
        const v = await fakeVetro((req, res) => reply(res, code, body));
        try {
            const info = await status(v.port);
            assert.deepEqual(info, { found: true, port: v.port, agentConnected: true, shard: expected });
            assert.equal(v.seen[0].method, 'GET');
            assert.equal(v.seen[0].url, '/plugins/arn0-screen-off/api/status');
        } finally { v.server.close(); }
    }
    assert.deepEqual(await status(1999), { found: false });
});

test('find reports which port answered and whether the root agent is connected', async () => {
    const v = await fakeVetro((req, res) => res.end('{}'));
    try {
        const found = await new Promise(resolve => ScreenOff.find(v.port, (endpoint, agent) => resolve({ endpoint, agent })));
        assert.equal(found.endpoint.port, v.port);
        assert.deepEqual(found.agent, { agentConnected: true });
    } finally { v.server.close(); }
    const none = await new Promise(resolve => ScreenOff.find(1999, (endpoint, agent) => resolve({ endpoint, agent })));
    assert.deepEqual(none, { endpoint: null, agent: null });
});

test('the Shard id matches the one packed in shards/', () => {
    assert.equal(ScreenOff.SHARD_ID, 'arn0-screen-off');
});
