# Arn0+ (Vetro Shard)

Lets Arn0+ turn the TV screen off when its screen saver goes black (**Settings → Screen saver →
Screen off → On**), and start, stop or restart apps from **Settings → System → Resource details →
Manage apps**.

## Install

1. In the Vetro dashboard open **Shards**, choose **Install from file**, and pick
   `arn0-0.2.0.vplugin` (from the Arn0+ release).
2. Switch the Shard **on**.
3. In Arn0+ open **Settings → Screen saver → Screen off**, then select **Test** and confirm. Press any remote button to turn the screen back on.

## What it does

`POST /plugins/arn0/api/off` runs one fixed command through Vetro's root agent:

```
busctl --timeout=3 call org.tizen.system.deviced /Org/Tizen/System/DeviceD/Display \
  org.tizen.system.deviced.display ChangeState s lcdoff
```

That is Samsung's Picture Off: the panel goes dark and the sound keeps playing. **Press any button on
the remote to turn the screen on again.** The command is fixed text; nothing from the request is ever
put into it. After Arn0+ receives a key following screen-off, it sends `POST /plugins/arn0/api/wake`;
this records an `awake` state for Vetro status and future troubleshooting, and runs no command. The TV
can consume the key that wakes the panel, so the notification is best-effort and may arrive on the next
key. `GET .../api/status` reports the current state (`unknown`, `off` or `awake`) and the last request.

## Commands it runs

| Command | Why |
| --- | --- |
| `busctl ... ChangeState s lcdoff` | Picture Off (above). |
| `app_launcher -S` | `GET /api/apps`: list the running apps (`appId (pid)` lines) for Manage apps. |
| `app_launcher -s <id>` | `POST /api/app/start?id=<id>`: start an app. |
| `app_launcher -t <id>`, then `app_launcher -k <id>` only if the app's process is still there after 2 s | `POST /api/app/stop?id=<id>`: stop an app, the same way Vetro's Task manager closes one. |
| the stop commands, then `sleep 1; app_launcher -s <id>` | `POST /api/app/restart?id=<id>`: restart an app. |

`<id>` must match `[A-Za-z0-9._-]{3,64}` or the request is refused with `invalid-app`. Apps whose id
contains `vetro` or `arn0`, and the TV's own `org.tizen.*` and `com.samsung.*` apps, are refused with
`protected-app`. Nothing else from a request is ever placed in a command.

## Permissions and network

`exec` (to run that one command). No network access, no files written.
