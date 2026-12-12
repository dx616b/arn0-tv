# Experimental: turning the screen off (needs Vetro and its Shard)

> **Development status:** This Vetro/root integration is not exposed in the public 0.9.14 UI. The setup below is for preview/development builds.

After **Go dark after** the screen saver draws a black screen. The panel is still on, so an OLED
still draws power. A web app cannot switch it off: `tizen.power` does not exist, and
`webapis.systemcontrol.setPanelMute` and `webapis.remotepower` throw `NotSupportedError` on a
consumer TV (measured on a Tizen 9 TV).

What does work is Samsung's **Picture Off**: the TV's display service switches to the state
`lcdoff`, the panel goes dark, the sound keeps playing, and any remote button wakes it. That call
needs root. Vetro has a root agent, and the **Arn0+ Shard** in `shards/arn0/`
runs exactly that one fixed command when Arn0+ asks.

## Set it up

1. Build the Shard with `npm run pack:shard`, then install the generated `arn0-0.1.1.vplugin`
   in Vetro using **Shards → Install from file** and switch it **on**. An unsigned file needs
   Vetro's **Developer mode** to be on.
2. In Arn0+ open **Settings → System → Vetro**. Leave the port on **Auto**, or set the port Vetro uses
   if it is not 9005, 8099 or 9000 This port is only for the optional screen-off integration. Press **Test connection**:
   it says where Vetro was found, whether its root agent is connected and whether the Shard is ready.
3. Press **Test screen off** and confirm. The screen goes off. **To turn it on again, press any button
   on the remote** (OK, an arrow or Back all work); nothing else is needed.
4. In a preview/development build where the control is exposed, set **Settings → Screen saver → Turn the screen off when it goes black (needs Vetro)** → **On**.

## What it sends

The saver asks Arn0+'s own background service (`127.0.0.1:8123`), which finds Vetro on its usual ports
(9005, 8099, 9000) by its agent status route (it answers at once, even when Vetro's root agent is
stuck) and then calls the Shard: `POST /plugins/arn0/api/off`, an empty request. The
Shard runs one fixed command through Vetro's root agent:

```
busctl --timeout=3 call org.tizen.system.deviced /Org/Tizen/System/DeviceD/Display \
  org.tizen.system.deviced.display ChangeState s lcdoff
```

The command checks its own age first and does nothing if Vetro's agent starts it more than 15 s after the request (Vetro's agent can be slow), so a late request cannot blank a screen someone has already woken. Nothing from the request is put into the command, the Shard has no other route that does anything
(`GET .../api/status` only reports its version), and an ordinary web page cannot reach the service
route (same loopback and origin checks as the other service routes).

Every answer is written to the Lab log as `Screen off via Vetro: …` or `Vetro connection: …`:

| Log text | Meaning |
| --- | --- |
| `ok; press any remote button…` | the Shard ran Picture Off |
| `Shard is not installed in Vetro` | install the file from step 1 |
| `Shard is installed but switched off` | switch it on in Vetro → Shards |
| `Vetro's root agent is not available` | Vetro's agent is down; restart Vetro |
| `Vetro did not answer in time` | Vetro's root agent is stuck (the request gives up after 6 s); restarting Vetro and its root agent clears it |
| `could not reach Vetro` / `Vetro was not found` | Vetro is not running, or on another port (set it under Settings → System → Vetro) |
| `the Arn0+ background service is not running` | the packaged service did not start |

## Turning the screen on again

The app never turns the screen back on by itself, because that needs root as well. The TV does it:
press **any button on the remote**.

The TV tells the app nothing when its panel goes off or on (measured: no visibility, focus or blur
event, and animation frames keep running), and the key that wakes it is not always passed on to the
app. So the saver does not wait for a key: once the TV confirms the screen is off, the saver runs
again at once with its text hidden. No new photo is fetched while the screen is off; the clock and the
slow drift keep going. The first key the app sees reveals the text and photo changes continue.

## Limits

- It happens once, when the saver goes black. Closing the saver by any other means leaves the TV as
  it is; the next remote button wakes it.
- It is off by default and does nothing without Vetro and the Shard.
