'use strict';
// Arn0+ screen off: runs Samsung's Picture Off, and nothing else, when Arn0+ asks for it.
// Needs the "exec" permission. Plain ES5 for Node 4.4+ on older TVs.

// The TV's display service switches to "lcdoff": the panel goes dark, the sound keeps playing, and
// any remote button wakes it. It answers "i 0" when it took the request. Fixed text, never built
// from the request.
var COMMAND = 'busctl --timeout=3 call org.tizen.system.deviced /Org/Tizen/System/DeviceD/Display ' +
    'org.tizen.system.deviced.display ChangeState s lcdoff';
var VERSION = '0.1.0';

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
        ctx.execute(COMMAND, 5000).then(function (r) {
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
