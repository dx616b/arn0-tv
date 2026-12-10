# Arn0+ screen off (Vetro Shard)

Lets Arn0+ turn the TV screen off when its screen saver goes black (**Settings → Screen saver →
Turn the screen off when it goes black**).

## Install

1. In the Vetro dashboard open **Shards**, choose **Install from file**, and pick
   `arn0-screen-off-0.1.0.vplugin` (from the Arn0+ release).
2. Switch the Shard **on**.
3. In Arn0+ open **Settings → System → Vetro** and press **Test connection**, then **Test screen off**.

## What it does

`POST /plugins/arn0-screen-off/api/off` runs one fixed command through Vetro's root agent:

```
busctl --timeout=3 call org.tizen.system.deviced /Org/Tizen/System/DeviceD/Display \
  org.tizen.system.deviced.display ChangeState s lcdoff
```

That is Samsung's Picture Off: the panel goes dark and the sound keeps playing. **Press any button on
the remote to turn the screen on again.** The command is fixed text; nothing from the request is ever
put into it. `GET .../api/status` reports the version and whether the last request worked.

## Permissions and network

`exec` (to run that one command). No network access, no files written.
