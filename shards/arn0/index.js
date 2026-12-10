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
var VERSION = '0.1.1';

function json(res, body, code) {
  res.writeHead(code || 200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

module.exports = function (ctx) {
  var last = null; // { at, ok } of the most recent request, in memory only

  return {
    start: function () {},
    stop: function () {},
    status: function () {
      return { last: last };
    },
    route: function (req, res, sub) {
      if (sub === 'status' && req.method === 'GET') {
        json(res, { ok: true, version: VERSION, last: last });
        return true;
      }
      if (sub === 'off' && req.method === 'POST') {
        if (req.resume) req.resume();
        ctx.execute(command(Date.now() / 1000), 8000).then(function (r) {
          var ok = !!r && !r.exit_code && !r.timed_out && String(r.stdout || '').trim() === 'i 0';
          last = { at: Date.now(), ok: ok };
          json(res, ok ? { ok: true } : { ok: false, reason: 'refused' }, ok ? 200 : 502);
        }, function () {
          last = { at: Date.now(), ok: false };
          json(res, { ok: false, reason: 'agent-unavailable' }, 503);
        });
        return true;
      }
      return false;
    }
  };
};
