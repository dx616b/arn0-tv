'use strict';
// Arn0+: runs Samsung's Picture Off, and nothing else, when Arn0+ asks for it.
// Needs the "exec" permission. Plain ES5 for Node 4.4+ on older TVs.

// The TV's display service switches to "lcdoff": the panel goes dark, the sound keeps playing, and
// any remote button wakes it. It answers "i 0" when it took the request. Fixed text, never built
// from the request.
var OFF = 'busctl --timeout=3 call org.tizen.system.deviced /Org/Tizen/System/DeviceD/Display ' +
    'org.tizen.system.deviced.display ChangeState s lcdoff';
// Vetro's root agent can run a command long after it was asked to. A screen that goes off a minute
// later, after someone woke the TV, is worse than none, so the command checks its own age first:
// the only variable part is the clock reading taken here, never anything from the request.
var MAX_AGE_S = 15;

function command(nowS) {
  return '[ $(( $(date +%s) - ' + Math.floor(nowS) + ' )) -le ' + MAX_AGE_S + ' ] && ' + OFF;
}
var VERSION = '0.2.0';

// App control: fixed Tizen app_launcher verbs on an app id that passed ID_RE. Nothing else from a
// request is ever placed in a command. Vetro, Arn0+ and the TV's own system apps are refused.
var ID_RE = /^[A-Za-z0-9._-]{3,64}$/;
var PROTECTED_RE = /vetro|arn0|^org\.tizen\.|^com\.samsung\./i;
var APP_ACTIONS = {
  start: function (id) { return 'app_launcher -s ' + id; },
  stop: function (id) { return 'app_launcher -t ' + id; },
  restart: function (id) { return 'app_launcher -t ' + id + '; sleep 1; app_launcher -s ' + id; }
};
var RUNNING = 'app_launcher -r';

function appIdOf(req) {
  var m = /[?&]id=([^&#]*)/.exec(String((req && req.url) || ''));
  var id = '';
  try { id = m ? decodeURIComponent(m[1]) : ''; } catch (e) { id = ''; }
  return ID_RE.test(id) ? id : null;
}

function runningIds(stdout) {
  var seen = {};
  var out = [];
  (String(stdout || '').match(/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+|\b\d{8,}\b/g) || []).forEach(function (id) {
    if (ID_RE.test(id) && !seen[id]) { seen[id] = true; out.push(id); }
  });
  return out;
}

function json(res, body, code) {
  res.writeHead(code || 200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

module.exports = function (ctx) {
  var last = null; // { at, action, ok } of the most recent request, in memory only
  var state = 'unknown'; // 'off' after a successful command, 'awake' after Arn0+ reports a received key

  return {
    start: function () {},
    stop: function () {},
    status: function () {
      return { state: state, last: last };
    },
    route: function (req, res, sub) {
      if (sub === 'status' && req.method === 'GET') {
        json(res, { ok: true, version: VERSION, state: state, last: last });
        return true;
      }
      if (sub === 'wake' && req.method === 'POST') {
        if (req.resume) req.resume();
        state = 'awake';
        last = { at: Date.now(), action: 'wake', ok: true };
        json(res, { ok: true, state: state });
        return true;
      }
      if (sub === 'apps' && req.method === 'GET') {
        ctx.execute(RUNNING, 8000).then(function (r) {
          var ok = !!r && !r.exit_code && !r.timed_out;
          json(res, ok ? { ok: true, apps: runningIds(r.stdout), raw: String(r.stdout || '').slice(0, 600) } : { ok: false, reason: 'refused' }, ok ? 200 : 502);
        }, function () {
          json(res, { ok: false, reason: 'agent-unavailable' }, 503);
        });
        return true;
      }
      var appMatch = /^app\/(start|stop|restart)$/.exec(sub || '');
      if (appMatch && req.method === 'POST') {
        if (req.resume) req.resume();
        var id = appIdOf(req);
        if (!id) { json(res, { ok: false, reason: 'invalid-app' }, 400); return true; }
        if (PROTECTED_RE.test(id)) { json(res, { ok: false, reason: 'protected-app' }, 403); return true; }
        var act = appMatch[1];
        ctx.execute(APP_ACTIONS[act](id), 12000).then(function (r) {
          var ok = !!r && !r.exit_code && !r.timed_out;
          last = { at: Date.now(), action: act, ok: ok };
          json(res, { ok: ok, reason: ok ? undefined : 'refused', output: String((r && r.stdout) || '').slice(0, 300) }, ok ? 200 : 502);
        }, function () {
          last = { at: Date.now(), action: act, ok: false };
          json(res, { ok: false, reason: 'agent-unavailable' }, 503);
        });
        return true;
      }
      if (sub === 'off' && req.method === 'POST') {
        if (req.resume) req.resume();
        ctx.execute(command(Date.now() / 1000), 8000).then(function (r) {
          var ok = !!r && !r.exit_code && !r.timed_out && String(r.stdout || '').trim() === 'i 0';
          state = ok ? 'off' : 'unknown';
          last = { at: Date.now(), action: 'off', ok: ok };
          json(res, ok ? { ok: true, state: state } : { ok: false, reason: 'refused' }, ok ? 200 : 502);
        }, function () {
          state = 'unknown';
          last = { at: Date.now(), action: 'off', ok: false };
          json(res, { ok: false, reason: 'agent-unavailable' }, 503);
        });
        return true;
      }
      return false;
    }
  };
};
