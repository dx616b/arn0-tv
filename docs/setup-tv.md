# Putting it on a TV

This guide has two halves. The first installs Arn0+ as an ordinary web app, which is reversible by
uninstalling it. The second, optional half makes the Home button open Arn0+, and is supported only
through [Vetro](https://github.com/andrearicci93/vetro).

## Part 1 — install the launcher

Prerequisites: the TV in Developer Mode on the same network as the device running the installer.

### Easiest — Apps2Samsung catalog

1. Install [Apps2Samsung](https://apps2samsung.com/) ([GitHub](https://github.com/Apps2Samsung/Apps2Samsung)).
2. Connect to the TV, open the catalog, and install **Arn0+**
   (also in the [community packages](https://github.com/Apps2Samsung/tizen-community-packages) bundle).
3. Open **Arn0+** from the Samsung app list and check it works: apps launch, HDMI tiles switch
   inputs, Settings saves across a restart.

### Manual — Custom WGT / build yourself

1. Download a release `.wgt` from [GitHub Releases](https://github.com/dx616b/arn0-tv/releases),
   or build with Node.js 20+:

   ```sh
   npm run build          # -> dist/Arn0Plus.wgt
   ```

2. Install with Apps2Samsung → **Custom WGT File**, or Tizen Studio's CLI. Use the same Samsung
   author certificate/profile used for the existing installation when updating. Apps2Samsung
   certificate options depend on its version and signing setup; do not assume that **Force Samsung
   certificate** should always be on or always be off. If an update reports an author-certificate
   mismatch, preserve the current install and resolve signing consistency before uninstalling,
   since uninstalling clears the launcher's saved settings.

3. Open it from the Samsung app list and check it works (same as above).

Stop here if you only want the dashboard. You can open it manually from the app list forever and
nothing about the TV's own behaviour has changed. **Part 2 is not required for the launcher to
work** — it only removes the manual step.

## Part 2 — Home button (Vetro only)

Part 2 is not required: you can open Arn0+ from the Samsung app list forever. Making the remote's
Home button open Arn0+ is supported **only through Vetro**. Arn0+ does not change the TV's Home
settings itself.

Vetro needs root on the TV, and root is not available on every model or firmware. Check Vetro's
[compatibility table](https://github.com/andrearicci93/vetro#compatibility) for your TV first.

1. Install Arn0+ (Part 1) and open it once.
2. Install Vetro by following its [installation guide](https://github.com/andrearicci93/vetro/blob/main/app/docs/INSTALLATION.md),
   and open its dashboard from a phone or computer on the same network.
3. In the dashboard open **Vetro UI → Launcher**, choose **another app** (the custom launcher) for
   what the Home key opens, and pick **Arn0+** from the list of installed apps.
4. Press Home on the remote to check it opens Arn0+.

If Vetro lists more than one Arn0+ entry, you have more than one installed copy. Uninstall the extra
copies and keep one, because duplicate installs can leave a stale companion service running.

## Recovery

- **Home opens something unexpected.** In Vetro's **Vetro UI → Launcher**, switch the Home key back to
  Samsung's Home or the Vetro launcher.
- **The launcher misbehaves.** Change Vetro's launcher setting back before uninstalling Arn0+, so Home
  is never pointed at an app that is gone.
- **Arn0+ is open and you need the TV's own settings.** Use **Settings → Samsung Home** in Arn0+, which
  opens Samsung's Home and puts TV settings one press away.
- To remove Vetro's changes completely, use its **Restore the TV** before removing the app; see Vetro's
  [installation guide](https://github.com/andrearicci93/vetro/blob/main/app/docs/INSTALLATION.md#uninstalling).

Vetro's behaviour and support are documented in its own repository. For problems with Home
remapping, check there first.

## If you are forking this

Part 1 transfers to any Tizen TV with modest effort. A coding agent is useful for the browser-preview
and launcher work. For anything that touches a real TV, give it access to the TV on your local
network and have it read before it writes.
