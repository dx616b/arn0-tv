# Experimental: turning the screen off (needs Vetro and its Shard)

> **Availability:** This opt-in Vetro/root integration is included in Arn0+ v0.9.16 and later. It has only been verified on the test setup listed in the README; other TV models and firmware may behave differently.

After **Go dark after** the screen saver draws a black screen. The panel is still on, so an OLED
still draws power. A web app cannot switch it off: `tizen.power` does not exist, and
`webapis.systemcontrol.setPanelMute` and `webapis.remotepower` throw `NotSupportedError` on a
consumer TV (measured on a Tizen 9 TV).

What does work is Samsung's **Picture Off**: the TV's display service switches to the state
`lcdoff`, the panel goes dark, the sound keeps playing, and any remote button wakes it. That call
needs root. Vetro has a root agent, and the **Arn0+ Shard** in `shards/arn0/`
runs exactly that one fixed command when Arn0+ asks.

## Set it up

1. Build the Shard with `npm run pack:shard`, then install the generated `arn0-0.1.2.vplugin`
   in Vetro using **Shards → Install from file** and switch it **on**. An unsigned file needs
   Vetro's **Developer mode** to be on.
2. In Arn0+ open **Settings → Screen saver → Screen off**. Leave the Vetro port on **Auto**, or
   set the port Vetro uses if it is not 9005, 8099 or 9000. Select **Test** and confirm to try the
   full screen-off action. **To turn the screen on again, press any button on the remote**.
3. Set **Screen off → On** to have the screen turn off automatically after the saver goes dark.

## What it sends

The saver asks Arn0+'s own background service (`127.0.0.1:8123`), which finds Vetro on its usual ports
(9005, 8099, 9000) by its agent status route (it answers at once, even when Vetro's root agent is
stuck) and then calls the Shard: `POST /plugins/arn0/api/off`, an empty request. The
Shard runs one fixed command through Vetro's root agent:

```
busctl --timeout=3 call org.tizen.system.deviced /Org/Tizen/System/DeviceD/Display \
  org.tizen.system.deviced.display ChangeState s lcdoff
```

The command checks its own age first and does nothing if Vetro's agent starts it more than 15 s after the request (Vetro's agent can be slow), so a late request cannot blank a screen someone has already woken. Nothing from the request is put into the command. The only other Shard action is `POST /plugins/arn0/api/wake`, which records a best-effort wake notification and runs no command; `GET .../api/status` reports the current state and last action. An ordinary web page cannot reach the companion routes (same loopback and origin checks as the other service routes).

Every answer is written to the Lab log as `Screen off via Vetro: …`:

| Log text | Meaning |
| --- | --- |
| `ok; press any remote button…` | the Shard ran Picture Off |
| `Shard is not installed in Vetro` | install the file from step 1 |
| `Shard is installed but switched off` | switch it on in Vetro → Shards |
| `Vetro's root agent is not available` | Vetro's agent is down; restart Vetro |
| `Vetro did not answer in time` | Vetro's root agent did not finish within the 10 s request deadline; restart Vetro and its root agent if it persists |
| `could not reach Vetro` / `Vetro was not found` | Vetro is not running, or on another port (set it under Settings → Screen saver → Screen off) |
| `the Arn0+ background service is not running` | the packaged service did not start |

## Turning the screen on again

The app never turns the screen back on by itself, because that needs root as well. The TV does it:
press **any button on the remote**.

The TV tells the app nothing when its panel goes off or on (measured: no visibility, focus or blur
event, and animation frames keep running), and it may consume the key that wakes the panel. Once the
TV confirms the screen is off, the saver runs again at once with its text hidden. When Arn0+ receives
a key afterward, it sends the Shard a best-effort wake notification so Vetro can mark the state awake;
if the wake key is consumed, the notification waits until the next key Arn0+ receives. No new photo is
fetched while the screen is off; the clock and slow drift keep going. The first key Arn0+ receives
reveals the text and resumes photo changes.

## Limits

- It happens once, when the saver goes black. Closing the saver by any other means leaves the TV as
  it is; the next remote button wakes it.
- It is off by default and does nothing without Vetro and the Shard.
