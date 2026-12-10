# Really turning the screen off (needs Vetro)

After **Go dark after** the screen saver draws a black screen. The panel is still on, so an OLED
still draws power. A web app cannot switch it off: `tizen.power` does not exist, and
`webapis.systemcontrol.setPanelMute` and `webapis.remotepower` throw `NotSupportedError` on a
consumer TV (measured on a Tizen 9 TV).

What does work is Samsung's **Picture Off**: the TV's display service switches to the state
`lcdoff`, the panel goes dark, the sound keeps playing, and any remote key wakes it. That call needs
root. Vetro has a root agent and a Remapper action **Turn off screen** that
runs exactly it, and a Remapper rule can be started with an **HTTP trigger**.

## Set it up

1. In Vetro, open the **Remapper** and add a rule:
   - Trigger: **HTTP**, value `arn0-screen-off`
   - Action: **Turn off screen**
2. In Arn0+, open **Settings → System → Vetro**. Leave the port on **Auto**, or set the port Vetro
   uses if it is not 9005, 8099 or 9000 (Resource details uses the same port). Press **Test
   connection**: it says where Vetro was found and whether its root agent is connected.
3. Press **Test screen off** and confirm. The screen goes off. **To turn it on again, press any button on the remote** (OK, an arrow or Back all work); nothing else is needed. If it says Vetro has no
   rule for it, create the rule from step 1.
4. **Settings → Screen saver → Turn the screen off when it goes black (needs Vetro)** → **On**.

## What it sends

The saver asks Arn0+'s own background service (`127.0.0.1:8123`), which finds Vetro on its usual ports (9005, 8099, 9000) by its
agent status route, which answers at once even when Vetro's root agent is stuck, and then sends one request: `POST /remap/run` with
`{"type":"http","value":"arn0-screen-off"}`. Vetro runs the rule the user made. No command, no key and
no root call is sent by Arn0+, and an ordinary web page cannot reach the route (the same loopback and
origin checks as the other service routes).

Every answer is written to the Lab log as `Screen off via Vetro: …`:

| Log text | Meaning |
| --- | --- |
| `ok, the rule ran` | Vetro ran the rule |
| `Vetro has no rule for it` | Vetro answered but has no rule with HTTP trigger `arn0-screen-off` |
| `Vetro did not answer in time` | Vetro's root agent is not answering (the request gives up after 5 s). Restarting Vetro and its root agent clears it |
| `could not reach Vetro` / `Vetro was not found` | Vetro is not running, or on another port (set it under Settings → System → Vetro) |
| `the Arn0+ background service is not running` | the packaged service did not start |

## Turning the screen on again

The app never turns the screen back on by itself, because that needs root as well. The TV does it: press
**any button on the remote**. That is the same as Picture Off from a remote key. The press wakes the
panel; whether it also wakes the saver or is used up by the TV depends on the TV, so a second press
may be needed to bring the saver off the black screen.

## Limits

- It happens once, when the saver goes black. Closing the saver by any other means leaves the TV as
  it is; the next remote key wakes it.
- It is off by default and does nothing without Vetro.
- The first key press after Picture Off wakes the TV. Whether that same key also reaches Arn0+ and
  wakes the saver depends on the TV; the Lab log shows what happened.
