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

test('it asks Vetro to run the one named rule and sends nothing else', async () => {
    const v = await fakeVetro((req, res) => { res.setHeader('Content-Type', 'application/json'); res.end('{"ok":true,"sent":1,"skipped":[],"transport":"native"}'); });
    try {
        assert.equal(await run(v.port), null);
        assert.equal(v.seen.length, 1);
        assert.equal(v.seen[0].method, 'POST');
        assert.equal(v.seen[0].url, '/remap/run');
        assert.deepEqual(JSON.parse(v.seen[0].body), { type: 'http', value: 'arn0-screen-off' });
    } finally { v.server.close(); }
});

test('Vetro answering without that rule is reported, so the user knows to create it', async () => {
    const v = await fakeVetro((req, res) => { res.end('{"ok":true,"sent":0,"skipped":[],"transport":"native"}'); });
    try { assert.equal(await run(v.port), 'no-rule'); } finally { v.server.close(); }
});

test('a refusal or an error status from Vetro is reported with its own reason', async () => {
    let v = await fakeVetro((req, res) => { res.end('{"ok":false,"error":"x"}'); });
    try { assert.equal(await run(v.port), 'vetro-refused'); } finally { v.server.close(); }
    v = await fakeVetro((req, res) => { res.statusCode = 403; res.end('{}'); });
    try { assert.equal(await run(v.port), 'vetro-http-403'); } finally { v.server.close(); }
    v = await fakeVetro((req, res) => { res.end('not json'); });
    try { assert.equal(await run(v.port), 'vetro-refused'); } finally { v.server.close(); }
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
    const reason = await run(1999);
    assert.ok(typeof reason === 'string' && reason.length > 0);
});

test('the trigger name is the one the docs tell the user to create', () => {
    assert.equal(ScreenOff.TRIGGER, 'arn0-screen-off');
});

test('it needs no healthy root agent to find Vetro: only the instant status route is used', async () => {
    const hits = [];
    const server = http.createServer((req, res) => {
        hits.push(req.method + ' ' + req.url);
        if (req.url === '/exec' && req.method === 'GET') { res.end('{"connected":true,"agent":{}}'); return; }
        if (req.url === '/remap/run') { res.end('{"ok":true,"sent":1}'); return; }
        /* /monitor and anything else would hang, like Vetro with a stuck agent */
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        assert.equal(await run(server.address().port), null);
        assert.deepEqual(hits, ['GET /exec', 'POST /remap/run']);
    } finally { server.close(); }
});

test('a local server that is not Vetro never receives the trigger', async () => {
    const hits = [];
    const server = http.createServer((req, res) => { hits.push(req.method + ' ' + req.url); res.end('{"hello":"world"}'); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        assert.equal(await run(server.address().port), 'vetro-not-found');
        assert.ok(hits.every(h => h === 'GET /exec'), hits.join());
    } finally { server.close(); }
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
