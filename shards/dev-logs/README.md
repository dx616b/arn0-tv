# Dev logs

Prepares curated Tizen and Vetro logs as a size-capped `.tar.gz` and lets you download it in a **normal browser tab**. Vetro’s Shard iframe is `sandbox="allow-scripts"` only (no `allow-downloads`), so in-frame downloads are blocked by the browser.

Temp file is deleted after the download or within ~10 minutes.

## Profiles

| Profile | Contents |
| --- | --- |
| **core** (default) | Device info, `/var/log/appfw/**`, launcher/tuner/Vetro files, exceptions, KPI, plus **runtime**: last ~25s `vlog` (`device/vlog.txt`) and a filtered app extract (`device/vlog-app.txt`). Classic `dlog` is included only when non-empty (often empty when the TV uses vlog). |
| **apps** | core + Google Cast cache logs, TV Store logs, SmartThings hub `*.log`, `isf.log` (not Chromium LevelDB/session files) |
| **full** | apps + remaining plain text files under `/var/log` |

## Permissions

`exec`: export runs root shell commands through Vetro’s agent (`cp`/`head`/`tar`/`gzip`/`dlogutil`/`cat`/`uname`/`ls`/`mkdir`/`rm` of **plugin temp dirs** only). System log files are never deleted or truncated.

## Commands it runs

On **Export**, one script (base64-wrapped) that:

- Builds a temp tree under this Shard’s `out/` folder
- Copies allowlisted files with `head -c` (2 MB per file)
- Runs `vlogutil -t 25|45` (runtime ring) into capped `vlog.txt` + filtered `vlog-app.txt`; optional small `dlogutil -t 300` when the ring has data
- Builds a temp `.tar.gz` (cap ~20 MB)
- Holds the archive briefly and shows a ready page with a **new-tab** download link (`bundle`)
- Deletes the temp archive after download or when it expires (~10 minutes)

## Network

None. The page talks only to its own routes on the TV (`ui`, `status`, `collect`, `bundle`).

## Data it keeps

- `config.json` — last export metadata only
- Brief temp archive under `out/` until you download it or it expires

## UI notes

1. **Prepare export** → waits, then shows “Export ready”
2. **Open download in new tab** (or right-click → Open link in new tab), or paste the shown URL into the address bar
3. File is removed from the TV after that

## Limits

- Archive ~20 MB, per-file 2 MB, vlog 4 MB + vlog-app 2 MB
- Export time limit 60 s (Vetro command queue)
- One export at a time

## Tested

Samsung Tizen 9.0 TV (`T-PTMLDDEUC-0090`), kernel 5.4 ARMv7, Vetro with Shards (API 1), installed from a file via Developer mode.
