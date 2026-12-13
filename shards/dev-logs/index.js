'use strict';
// Dev logs: on demand, collect curated Tizen/Vetro logs into a size-capped tar.gz under ctx.dir/out.
// Needs the "exec" permission. Plain ES5 for Node 4.4+ on older TVs.
var fs = require('fs');
var path = require('path');

var MAX_BODY = 4096;
var MAX_ARCHIVE = 20 * 1024 * 1024;
var MAX_FILE = 2 * 1024 * 1024;
var MAX_DLOG = 512 * 1024;           // classic dlog (often empty when vlog=1)
var MAX_VLOG = 4 * 1024 * 1024;      // recent vlog window (runtime)
var MAX_VLOG_APP = 2 * 1024 * 1024;  // filtered app/runtime extract
var COLLECT_TIMEOUT = 60000;
var PENDING_TTL_MS = 10 * 60 * 1000;
var PROFILES = { core: 1, apps: 1, full: 1 };

function quote(s) {
  return "'" + String(s).replace(/'/g, "'\\''") + "'";
}

function json(res, body, code) {
  res.writeHead(code || 200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readJson(req, cb) {
  var chunks = [];
  var size = 0;
  var done = false;
  req.on('data', function (c) {
    size += c.length;
    if (size > MAX_BODY) {
      if (!done) {
        done = true;
        cb(new Error('Request too large'));
      }
      if (req.destroy) req.destroy();
      return;
    }
    chunks.push(c);
  });
  req.on('end', function () {
    if (done) return;
    done = true;
    var p;
    try {
      p = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    } catch (e) {
      return cb(new Error('Invalid JSON'));
    }
    if (!p || typeof p !== 'object' || Array.isArray(p)) return cb(new Error('Invalid JSON'));
    cb(null, p);
  });
  req.on('error', function (e) {
    if (!done) {
      done = true;
      cb(e);
    }
  });
}

function queryParam(req, name) {
  var raw = String(req && req.url || '');
  var q = raw.indexOf('?');
  if (q < 0) return null;
  var parts = raw.slice(q + 1).split('&');
  for (var i = 0; i < parts.length; i++) {
    var kv = parts[i].split('=');
    if (decodeURIComponent(kv[0] || '') === name) {
      try {
        return decodeURIComponent((kv[1] || '').replace(/\+/g, ' '));
      } catch (e) {
        return kv[1] || '';
      }
    }
  }
  return null;
}

function wantsHtml(req) {
  var accept = String(req && req.headers && req.headers.accept || '');
  if (req.method === 'GET') return true;
  if (/text\/html/i.test(accept) && !/application\/json/i.test(accept)) return true;
  var ct = String(req && req.headers && req.headers['content-type'] || '');
  return /application\/x-www-form-urlencoded/i.test(ct);
}

function renderUi(page, status, res) {
  var html = page || '';
  var boot = 'var BOOT=' + JSON.stringify(status || {}) + ';';
  if (html.indexOf('/*BOOT*/') >= 0) html = html.replace('/*BOOT*/', boot);
  else html = html.replace('<script>', '<script>' + boot);
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(html);
}

function saveLast(ctx, last) {
  var c = loadConfig(ctx);
  c.last = {
    at: last.at,
    profile: last.profile,
    file: last.file,
    size: last.size,
    files: last.files,
    error: last.error
  };
  saveConfig(ctx, c);
}

function loadHtml(ctx, name, fallback) {
  var places = [path.join(__dirname, name), path.join(ctx.dir || '', name)];
  for (var i = 0; i < places.length; i++) {
    try {
      return fs.readFileSync(places[i], 'utf8');
    } catch (e) { /* next */ }
  }
  return fallback || '<!DOCTYPE html><html><body><p>Page file missing: reinstall this Shard.</p></body></html>';
}

function loadPage(ctx) {
  return loadHtml(ctx, 'ui.html');
}

function loadReadyPage(ctx) {
  return loadHtml(ctx, 'ready.html');
}

function fmtSize(n) {
  if (typeof n !== 'number' || !(n >= 0)) return '—';
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1048576).toFixed(1) + ' MB';
}

function renderReady(ctx, readyPage, pending, res) {
  var html = readyPage || '';
  var payload = {
    file: pending && pending.file,
    size: pending && pending.size,
    sizeText: fmtSize(pending && pending.size),
    files: pending && pending.files,
    profile: pending && pending.profile
  };
  var boot = 'var READY=' + JSON.stringify(payload) + ';';
  if (html.indexOf('/*READY*/') >= 0) html = html.replace('/*READY*/', boot);
  else html = html.replace('<script>', '<script>' + boot);
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(html);
}

function loadConfig(ctx) {
  try {
    var c = ctx.config.get();
    return c && typeof c === 'object' && !Array.isArray(c) ? c : {};
  } catch (e) {
    return {};
  }
}

function saveConfig(ctx, c) {
  try {
    ctx.config.set(c);
    return true;
  } catch (e) {
    return false;
  }
}

function outDir(ctx) {
  return path.join(ctx.dir, 'out');
}

function fileSize(p) {
  try {
    return fs.statSync(p).size;
  } catch (e) {
    return 0;
  }
}

function unlinkQuiet(p) {
  try { fs.unlinkSync(p); } catch (e) { /* ignore */ }
}

function purgeOutFiles(dir, keepPath) {
  var names;
  try {
    names = fs.readdirSync(dir);
  } catch (e) {
    return;
  }
  for (var i = 0; i < names.length; i++) {
    var p = path.join(dir, names[i]);
    if (keepPath && p === keepPath) continue;
    try {
      if (fs.statSync(p).isFile()) unlinkQuiet(p);
    } catch (e2) { /* ignore */ }
  }
}

function publicStatus(ctx, running) {
  var c = loadConfig(ctx);
  var last = c.last && typeof c.last === 'object' ? c.last : null;
  // Archives are not kept on the TV; last.* is export metadata only.
  return { running: !!running, last: last, storedOnTv: false };
}

// Build a single bash script that copies allowlisted paths (with head -c caps), dumps dlog, tars, prunes.
function buildCollectScript(pluginDir, profile) {
  var out = path.join(pluginDir, 'out');
  var maxFile = MAX_FILE;
  var maxDlog = MAX_DLOG;
  var maxVlog = MAX_VLOG;
  var maxVlogApp = MAX_VLOG_APP;
  var vlogSecs = (profile === 'core') ? 25 : 45;
  var maxArchive = MAX_ARCHIVE;

  var lines = [];
  lines.push('set -e');
  lines.push('OUT=' + quote(out));
  lines.push('mkdir -p "$OUT"');
  // Temp only — client export deletes the archive after streaming.
  lines.push('rm -rf "$OUT"/work-* "$OUT"/dev-logs-*.tar.gz "$OUT"/.last_* "$OUT"/.last_overflow 2>/dev/null || true');
  lines.push('STAMP=$(date +%Y%m%d-%H%M%S 2>/dev/null || echo unknown)');
  lines.push('WORK="$OUT/work-$STAMP"');
  lines.push('ARCHIVE="$OUT/dev-logs-$STAMP.tar.gz"');
  lines.push('META="$WORK/MANIFEST.txt"');
  lines.push('COUNT_FILE="$WORK/.filecount"');
  lines.push('rm -rf "$WORK"');
  lines.push('mkdir -p "$WORK/device" "$WORK/var-log" "$WORK/owner" "$WORK/share" "$WORK/kpi" "$WORK/apps"');
  lines.push('echo 0 > "$COUNT_FILE"');
  lines.push('bump(){ n=$(cat "$COUNT_FILE"); echo $((n+1)) > "$COUNT_FILE"; }');
  lines.push('copy_cap(){');
  lines.push('  src="$1"; dest="$2"; max="$3"');
  lines.push('  if [ -f "$src" ] && [ -s "$src" ]; then');
  lines.push('    mkdir -p "$(dirname "$dest")"');
  lines.push('    head -c "$max" "$src" > "$dest" 2>/dev/null || true');
  lines.push('    if [ -s "$dest" ]; then bump; echo "OK $src -> $dest ($(wc -c < "$dest") bytes)" >> "$META"; else rm -f "$dest"; echo "SKIP empty $src" >> "$META"; fi');
  lines.push('  else');
  lines.push('    echo "MISS $src" >> "$META"');
  lines.push('  fi');
  lines.push('}');
  lines.push('copy_glob(){');
  lines.push('  pattern="$1"; dest_root="$2"; max="$3"');
  lines.push('  # shellcheck: expand pattern intentionally');
  lines.push('  for src in $pattern; do');
  lines.push('    [ -f "$src" ] || continue');
  lines.push('    case "$src" in *.tgz|*.tar|*.gz|*.zip|*.bin|*.so) continue ;; esac');
  lines.push('    base=$(basename "$src")');
  lines.push('    copy_cap "$src" "$dest_root/$base" "$max"');
  lines.push('  done');
  lines.push('}');

  lines.push('{');
  lines.push('  echo "dev-logs collect"');
  lines.push('  echo "profile=' + profile + '"');
  lines.push('  echo "stamp=$STAMP"');
  lines.push('  echo "started=$(date -Iseconds 2>/dev/null || date)"');
  lines.push('} > "$META"');

  // Device info
  lines.push('uname -a > "$WORK/device/uname.txt" 2>/dev/null || true');
  lines.push('if [ -s "$WORK/device/uname.txt" ]; then bump; fi');
  lines.push('copy_cap /etc/os-release "$WORK/device/os-release" ' + maxFile);
  lines.push('copy_cap /etc/tizen-release "$WORK/device/tizen-release" ' + maxFile);
  lines.push('copy_cap /etc/tizen-platform.conf "$WORK/device/tizen-platform.conf" ' + maxFile);
  lines.push('for f in /etc/*model* /etc/*version* /opt/etc/*model* /opt/etc/info*; do');
  lines.push('  [ -f "$f" ] || continue');
  lines.push('  copy_cap "$f" "$WORK/device/$(basename "$f")" ' + maxFile);
  lines.push('done');

  // core logs
  lines.push('copy_glob "/var/log/appfw/alarmmgr_log/*" "$WORK/var-log/appfw-alarmmgr" ' + maxFile);
  lines.push('copy_glob "/var/log/appfw/app-installers/*" "$WORK/var-log/appfw-installers" ' + maxFile);
  lines.push('copy_cap /opt/usr/home/owner/tvlauncher.log "$WORK/owner/tvlauncher.log" ' + maxFile);
  lines.push('copy_cap /opt/usr/home/owner/vetro-tuner.log "$WORK/owner/vetro-tuner.log" ' + maxFile);
  lines.push('copy_cap /opt/usr/home/owner/vetro-tuner.log.prev "$WORK/owner/vetro-tuner.log.prev" ' + maxFile);
  lines.push('copy_glob "/opt/usr/home/owner/share/vetro*.json*" "$WORK/share" ' + maxFile);
  lines.push('copy_glob "/opt/usr/home/owner/share/def/Exception__*.log" "$WORK/share/exceptions" ' + maxFile);
  lines.push('copy_cap /opt/usr/apps/sp-kpi/boot_reason_history "$WORK/kpi/boot_reason_history" ' + maxFile);
  lines.push('copy_glob "/opt/usr/apps/sp-kpi/hsm_log/*" "$WORK/kpi/hsm_log" ' + maxFile);
  lines.push('copy_glob "/opt/usr/apps/sp-kpi/socite_log/*" "$WORK/kpi/socite_log" ' + maxFile);

  // Runtime logs: on modern Tizen TVs vlog=1 and classic dlog rings are empty.
  // Prefer vlogutil (recent window), keep a small dlog attempt for older plog TVs.
  lines.push('if command -v vlogutil >/dev/null 2>&1; then');
  lines.push('  VRAW="$WORK/device/.vlog-raw.txt"');
  lines.push('  vlogutil -t ' + vlogSecs + ' -o "$VRAW" > "$WORK/device/vlog-meta.txt" 2>&1 || true');
  lines.push('  if [ -s "$VRAW" ]; then');
  lines.push('    head -c ' + maxVlog + ' "$VRAW" > "$WORK/device/vlog.txt"');
  lines.push('    bump');
  lines.push('    echo "OK vlogutil -t ' + vlogSecs + ' -> device/vlog.txt ($(wc -c < "$WORK/device/vlog.txt") bytes, raw $(wc -c < "$VRAW") bytes)" >> "$META"');
  // High-signal extract for app developers (console / WRT / package / errors / launcher).
  lines.push('    grep -a -iE "Arn0|WRT_|Console|CONSOLE|jsconsole|webkit|ERROR|FATAL|Exception|crash|pkgmgr|app_install|Certificate|LAUNCHER|vetro|tizen\\.tv" "$VRAW" 2>/dev/null | head -c ' + maxVlogApp + ' > "$WORK/device/vlog-app.txt" || true');
  lines.push('    if [ -s "$WORK/device/vlog-app.txt" ]; then bump; echo "OK vlog-app filter -> device/vlog-app.txt ($(wc -c < "$WORK/device/vlog-app.txt") bytes)" >> "$META"; else rm -f "$WORK/device/vlog-app.txt"; echo "SKIP empty vlog-app" >> "$META"; fi');
  lines.push('    rm -f "$VRAW"');
  lines.push('  else');
  lines.push('    echo "SKIP empty vlog" >> "$META"');
  lines.push('    rm -f "$VRAW"');
  lines.push('  fi');
  lines.push('else');
  lines.push('  echo "MISS vlogutil" >> "$META"');
  lines.push('fi');
  lines.push('if command -v dlogutil >/dev/null 2>&1; then');
  lines.push('  dlogutil -t 300 -v threadtime 2>/dev/null | head -c ' + maxDlog + ' > "$WORK/device/dlog.txt" || true');
  lines.push('  # Drop banner-only dumps (vlog-mode TVs often have empty dlog rings).');
  lines.push('  if [ -s "$WORK/device/dlog.txt" ] && [ "$(wc -c < "$WORK/device/dlog.txt")" -gt 200 ]; then bump; echo "OK dlogutil -t 300 -> device/dlog.txt ($(wc -c < "$WORK/device/dlog.txt") bytes)" >> "$META"; else rm -f "$WORK/device/dlog.txt"; echo "SKIP empty/banner dlog (likely vlog mode)" >> "$META"; fi');
  lines.push('else');
  lines.push('  echo "MISS dlogutil" >> "$META"');
  lines.push('fi');

  if (profile === 'apps' || profile === 'full') {
    lines.push('copy_glob "/opt/usr/home/owner/apps_rw/com.samsung.tv.googlecast-app/cache/logs/*" "$WORK/apps/googlecast-logs" ' + maxFile);
    lines.push('copy_cap /opt/usr/home/owner/apps_rw/com.samsung.tv.googlecast-app/cache/cast/crash_uploader.log "$WORK/apps/googlecast-crash_uploader.log" ' + maxFile);
    lines.push('copy_cap /opt/usr/home/owner/apps_rw/A2STVStore/data/tvstore.log "$WORK/apps/tvstore.log" ' + maxFile);
    lines.push('copy_cap /opt/usr/home/owner/apps_rw/A2STVStore/data/tvstore.prev.log "$WORK/apps/tvstore.prev.log" ' + maxFile);
    lines.push('copy_glob "/opt/usr/home/owner/apps_rw/com.samsung.tizen.smartthings-hub/data/var/log/*.log" "$WORK/apps/smartthings" ' + maxFile);
    lines.push('copy_glob "/opt/usr/home/owner/apps_rw/com.samsung.tizen.smartthings-hub/data/var/log/*/*.log" "$WORK/apps/smartthings" ' + maxFile);
    lines.push('copy_cap /opt/usr/home/owner/.config/.scim/isf.log "$WORK/apps/isf.log" ' + maxFile);
  }

  if (profile === 'full') {
    lines.push('for src in /var/log/bt_version /var/log/tallylog; do');
    lines.push('  copy_cap "$src" "$WORK/var-log/$(basename "$src")" ' + maxFile);
    lines.push('done');
    lines.push('copy_glob "/var/log/mused/*" "$WORK/var-log/mused" ' + maxFile);
    // Any other plain files directly under /var/log (not dirs we already covered)
    lines.push('for src in /var/log/*; do');
    lines.push('  [ -f "$src" ] || continue');
    lines.push('  case "$src" in *.tgz|*.tar|*.gz|*.zip) continue ;; esac');
    lines.push('  base=$(basename "$src")');
    lines.push('  case "$base" in faillog|bt_version|tallylog) continue ;; esac');
    lines.push('  copy_cap "$src" "$WORK/var-log/$base" ' + maxFile);
    lines.push('done');
  }

  lines.push('{');
  lines.push('  echo "finished=$(date -Iseconds 2>/dev/null || date)"');
  lines.push('  echo "files=$(cat "$COUNT_FILE")"');
  lines.push('} >> "$META"');

  lines.push('tar -C "$WORK" -czf "$ARCHIVE.tmp" .');
  lines.push('ASIZE=$(wc -c < "$ARCHIVE.tmp")');
  lines.push('if [ "$ASIZE" -gt ' + maxArchive + ' ]; then');
  lines.push('  echo "ERROR archive $ASIZE bytes exceeds cap ' + maxArchive + '" >> "$META"');
  lines.push('  # Still publish truncated? Prefer fail: keep META-only tiny archive');
  lines.push('  rm -f "$ARCHIVE.tmp"');
  lines.push('  mkdir -p "$WORK.cap"');
  lines.push('  cp "$META" "$WORK.cap/MANIFEST.txt"');
  lines.push('  echo "Archive exceeded ' + maxArchive + ' bytes; only MANIFEST kept." > "$WORK.cap/OVERFLOW.txt"');
  lines.push('  tar -C "$WORK.cap" -czf "$ARCHIVE.tmp" .');
  lines.push('  rm -rf "$WORK.cap"');
  lines.push('  echo overflow > "$OUT/.last_overflow"');
  lines.push('else');
  lines.push('  rm -f "$OUT/.last_overflow"');
  lines.push('fi');
  lines.push('mv "$ARCHIVE.tmp" "$ARCHIVE"');
  lines.push('echo "$STAMP" > "$OUT/.last_stamp"');
  lines.push('cat "$COUNT_FILE" > "$OUT/.last_files"');
  lines.push('wc -c < "$ARCHIVE" > "$OUT/.last_size"');
  lines.push('rm -rf "$WORK"');
  lines.push('echo DONE');

  return lines.join('\n');
}

function sendAndDelete(res, fullPath, fileName, onDone) {
  var finished = false;
  function done() {
    if (finished) return;
    finished = true;
    unlinkQuiet(fullPath);
    if (onDone) onDone();
  }
  var st;
  try {
    st = fs.statSync(fullPath);
  } catch (e) {
    done();
    return false;
  }
  res.writeHead(200, {
    'content-type': 'application/octet-stream',
    'content-length': st.size,
    'content-disposition': 'attachment; filename="' + fileName + '"',
    'cache-control': 'no-store'
  });
  var stream = fs.createReadStream(fullPath);
  stream.on('error', function () {
    try { res.end(); } catch (e2) { /* ignore */ }
    done();
  });
  res.on('finish', done);
  res.on('close', done);
  stream.pipe(res);
  return true;
}

function runCollect(ctx, profile) {
  var script = buildCollectScript(ctx.dir, profile);
  var b64;
  if (typeof Buffer.from === 'function') {
    b64 = Buffer.from(script, 'utf8').toString('base64');
  } else {
    b64 = new Buffer(script, 'utf8').toString('base64');
  }
  // Decode and run under bash/sh; stdin closed.
  var cmd = '__s="$(echo ' + b64 + ' | base64 -d)"; if command -v bash >/dev/null 2>&1; then bash -c "$__s" </dev/null; else sh -c "$__s" </dev/null; fi';
  return ctx.execute(cmd, COLLECT_TIMEOUT).then(function (r) {
    var stampPath = path.join(outDir(ctx), '.last_stamp');
    var stamp = '';
    try {
      stamp = fs.readFileSync(stampPath, 'utf8').trim();
    } catch (e) { /* none */ }
    var file = stamp ? 'dev-logs-' + stamp + '.tar.gz' : null;
    var full = file ? path.join(outDir(ctx), file) : null;
    var size = full ? fileSize(full) : 0;
    var files = 0;
    try {
      files = parseInt(fs.readFileSync(path.join(outDir(ctx), '.last_files'), 'utf8').trim(), 10) || 0;
    } catch (e2) { /* ignore */ }

    var overflow = false;
    try {
      fs.accessSync(path.join(outDir(ctx), '.last_overflow'));
      overflow = true;
    } catch (e3) { /* no */ }

    var err = null;
    if (r.timed_out) err = 'Collect timed out after ' + (COLLECT_TIMEOUT / 1000) + 's';
    else if (!file || !size) err = 'Collect produced no archive' + (r.stderr ? ': ' + String(r.stderr).slice(0, 200) : '');
    else if (overflow) err = 'Archive exceeded size cap; MANIFEST-only overflow bundle saved';

    return {
      at: new Date().toISOString(),
      profile: profile,
      file: file,
      fullPath: full,
      size: size,
      files: files,
      error: err,
      exit_code: r.exit_code,
      timed_out: !!r.timed_out
    };
  });
}

module.exports = function (ctx) {
  var page = null;
  var readyPage = null;
  var running = false;
  // Brief hold so the user can open the download outside the sandboxed iframe.
  var pending = null; // { fullPath, file, size, files, profile, at, expires }
  var pendingTimer = null;

  function clearPendingTimer() {
    if (pendingTimer) {
      try { clearTimeout(pendingTimer); } catch (e) { /* ignore */ }
      pendingTimer = null;
    }
  }

  function dropPending() {
    clearPendingTimer();
    if (pending && pending.fullPath) unlinkQuiet(pending.fullPath);
    pending = null;
    purgeOutFiles(outDir(ctx));
  }

  function armPending(last) {
    clearPendingTimer();
    if (pending && pending.fullPath && pending.fullPath !== last.fullPath) {
      unlinkQuiet(pending.fullPath);
    }
    purgeOutFiles(outDir(ctx), last.fullPath);
    pending = {
      fullPath: last.fullPath,
      file: last.file,
      size: last.size,
      files: last.files,
      profile: last.profile,
      at: last.at,
      expires: Date.now() + PENDING_TTL_MS
    };
    pendingTimer = setTimeout(function () { dropPending(); }, PENDING_TTL_MS);
    if (pendingTimer && pendingTimer.unref) pendingTimer.unref();
  }

  function statusWithPending() {
    var s = publicStatus(ctx, running);
    s.pending = !!(pending && pending.expires > Date.now());
    return s;
  }

  return {
    start: function () {
      page = loadPage(ctx);
      readyPage = loadReadyPage(ctx);
      try {
        fs.mkdirSync(outDir(ctx));
      } catch (e) { /* exists or not writable yet */ }
      dropPending();
    },
    stop: function () {
      page = null;
      readyPage = null;
      dropPending();
    },
    status: function () {
      return statusWithPending();
    },
    route: function (req, res, sub) {
      if (sub === 'ui' && req.method === 'GET') {
        renderUi(page, statusWithPending(), res);
        return true;
      }
      if (sub === 'status' && req.method === 'GET') {
        if (wantsHtml(req) && /text\/html/i.test(String(req.headers.accept || ''))) {
          renderUi(page, statusWithPending(), res);
          return true;
        }
        json(res, statusWithPending());
        return true;
      }
      // Bundle: stream once from a normal browser tab (iframe sandbox blocks downloads).
      if (sub === 'bundle' && req.method === 'GET') {
        if (!pending || pending.expires <= Date.now() || !pending.fullPath) {
          dropPending();
          res.writeHead(410, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
          res.end('Export expired or already downloaded. Go back to Dev logs and export again.');
          return true;
        }
        var hold = pending;
        pending = null;
        clearPendingTimer();
        if (!sendAndDelete(res, hold.fullPath, hold.file, function () {
          purgeOutFiles(outDir(ctx));
        })) {
          purgeOutFiles(outDir(ctx));
          res.writeHead(410, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
          res.end('Export file missing. Go back to Dev logs and export again.');
        }
        return true;
      }
      // GET collect?profile=… builds a temp archive and shows a “ready” page with a new-tab link.
      if (sub === 'collect' && (req.method === 'GET' || req.method === 'POST')) {
        var showReady = req.method === 'GET';
        function begin(profile) {
          profile = profile || 'core';
          if (!PROFILES[profile]) {
            if (showReady) {
              saveLast(ctx, { at: new Date().toISOString(), profile: profile, file: null, size: 0, files: 0, error: 'profile must be core, apps, or full' });
              renderUi(page, statusWithPending(), res);
            } else json(res, { error: 'profile must be core, apps, or full' }, 400);
            return;
          }
          if (running) {
            if (showReady) renderUi(page, statusWithPending(), res);
            else json(res, { error: 'A collect is already running' }, 409);
            return;
          }
          running = true;
          runCollect(ctx, profile).then(function (last) {
            saveLast(ctx, {
              at: last.at,
              profile: last.profile,
              file: last.file,
              size: last.size,
              files: last.files,
              error: last.error
            });
            running = false;
            if (last.error || !last.fullPath || !last.file) {
              unlinkQuiet(last.fullPath);
              purgeOutFiles(outDir(ctx));
              if (showReady) renderUi(page, statusWithPending(), res);
              else json(res, statusWithPending(), 503);
              return;
            }
            if (showReady) {
              armPending(last);
              renderReady(ctx, readyPage, pending, res);
              return;
            }
            // JSON/API: do not keep the archive on the TV.
            unlinkQuiet(last.fullPath);
            purgeOutFiles(outDir(ctx));
            json(res, statusWithPending());
          }, function (e) {
            saveLast(ctx, {
              at: new Date().toISOString(),
              profile: profile,
              file: null,
              size: 0,
              files: 0,
              error: String(e && e.message || e)
            });
            running = false;
            dropPending();
            if (showReady) renderUi(page, statusWithPending(), res);
            else json(res, statusWithPending(), 503);
          });
        }
        if (req.method === 'GET') {
          begin(queryParam(req, 'profile') || 'core');
          return true;
        }
        var ct = String(req.headers && req.headers['content-type'] || '');
        if (/application\/json/i.test(ct)) {
          showReady = false;
          readJson(req, function (err, body) {
            if (err) return json(res, { error: err.message }, 400);
            begin(body && body.profile ? String(body.profile) : 'core');
          });
          return true;
        }
        var chunks = [];
        var size = 0;
        req.on('data', function (c) {
          size += c.length;
          if (size <= MAX_BODY) chunks.push(c);
        });
        req.on('end', function () {
          var profile = queryParam(req, 'profile');
          if (!profile && chunks.length) {
            var raw = Buffer.concat(chunks).toString('utf8');
            var m = /(?:^|&)profile=([^&]*)/.exec(raw);
            if (m) {
              try { profile = decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (e) { profile = m[1]; }
            }
          }
          begin(profile || 'core');
        });
        req.on('error', function () { begin('core'); });
        return true;
      }
      if (sub === 'download' && req.method === 'GET') {
        res.writeHead(303, { Location: pending ? 'bundle' : 'ui', 'cache-control': 'no-store' });
        res.end();
        return true;
      }
      return false;
    }
  };
};
