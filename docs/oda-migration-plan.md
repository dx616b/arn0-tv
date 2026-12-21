# Oda transition plan

**Status: proposed.** This plan describes a future rebrand and migration from Arn0+. No package identity, catalog listing, or release changes should happen until the migration transfer has been proven on a Samsung TV.

## Goal

Publish Oda as a distinct, independently maintained launcher while retaining clear credit to NelsonEU's Arn0 TV and allowing existing Arn0+ users to install Oda alongside it, copy their setup, verify Oda, and then remove Arn0+ themselves.

## Repository and attribution

- Create Oda as a normal standalone GitHub repository, not through GitHub's Fork button.
- Bring across the current source, commit history, and release history where practical; do not start from an empty repository and lose project provenance.
- Preserve the applicable license and copyright notices. Explain in Oda's README/About that it originated as a community fork of NelsonEU's Arn0 TV and is now independently maintained.
- Keep the Arn0+ repository available throughout the transition. Archive it only after Oda's release, catalog entry, and migration have been verified; do not delete it as part of the launch.

## Separate installation identity

Oda must be installable beside Arn0+ before migration, so give Oda its own unique Tizen widget/application/package identity. This intentionally means its app storage starts separately. Choose and validate the new package ID against Tizen's format and length requirements before building.

Keep Vetro compatibility identifiers stable initially where possible (the existing Shard ID and `/plugins/arn0` route). The Shard's visible name and description can become Oda while retaining those internal identifiers. Revisit changing them only as a separate compatibility migration.

## User-driven settings migration

The proposed flow is **export from Arn0+ → install Oda → import in Oda → verify → uninstall Arn0+**. The old app must not be modified or removed by the import.

1. Add **Prepare Oda migration** in Arn0+ Settings. It gathers a versioned backup of user preferences and configuration, including Home layout/shortcuts, appearance, wallpaper sources and choices, weather, music/radio selections, screensaver settings, and saved pins. Include pinned image data if feasible; transient caches and current playback state are not required.
2. Before implementation, prove that both apps can reliably write/read a file in TV-shared Documents storage using Tizen's filesystem API and required privileges. If this fails on supported TVs, use a user-selected USB drive instead. Do not rely on private `localStorage` or IndexedDB being shared.
3. Handle credentials deliberately. Never export them silently. Offer an explicit choice and protect included secrets with encryption, or explain which credentials must be entered again. The current developer-oriented settings export is not a migration backup and intentionally omits some credentials.
4. Add **Import Arn0+ setup** in Oda. Validate the backup's version, structure, and size before applying anything; preserve the backup and Oda's existing state on failure; show a summary of what imported successfully.
5. Keep Arn0+ installed until the user confirms Oda works. Then offer instructions to delete Arn0+ and remove the temporary backup.

## Listings and release

- Add a distinct Oda listing to Apps2Samsung with the new repository as its source. Verify that **Source code** opens Oda, not NelsonEU's upstream. Keep the Arn0+ listing during the transition and point its description to the Oda migration instructions.
- Update the Vetro Shard's displayed name, description, and source to Oda while retaining the compatibility identifiers above. Publish and test the Shard metadata/package with Oda before changing the old listing.
- Rebrand the visible app name, icon, UI copy, README, screenshots, release notes, and package assets. Keep the upstream-origin statement and license notices.

## TV validation and cutover

Before announcing Oda, test on supported Samsung TV hardware:

- Install Arn0+ and Oda side by side and confirm each launches independently.
- Migrate a realistic setup, including configured providers and pinned photos; check both successful import and a malformed/failed backup.
- Verify Home-button mapping, Quick Picks, music, wallpaper rotation, screensaver, resource details, and Vetro features.
- Confirm Apps2Samsung installs Oda and its Source code link points to the Oda repository; confirm the Vetro Shard works with Oda.
- Confirm Arn0+ still works until the user removes it, and that deleting Arn0+ after successful import does not delete Oda's data.

Keep Arn0+ releases and the migration instructions available for rollback and late adopters. Archive the old repository only after this path is working in the published catalogs.
