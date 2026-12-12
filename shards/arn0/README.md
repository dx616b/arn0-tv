# Arn0+ (Vetro Shard)

Lets Arn0+ turn the TV screen off when its screen saver goes black (**Settings → Screen saver →
Screen off → On**).

## Install

1. In the Vetro dashboard open **Shards**, choose **Install from file**, and pick
   `arn0-0.1.2.vplugin` (from the Arn0+ release).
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

## Permissions and network

`exec` (to run that one command). No network access, no files written.
