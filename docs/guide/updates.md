# Update, stop and settings

| To | Run |
|---|---|
| Get the newest version | `~/agnti/setup update` |
| See what is running | `~/agnti/setup look` |
| Stop AGNTI and keep everything | `~/agnti/setup off` |
| Start it again | `~/agnti/setup` |
| Get your sign-in code | `~/agnti/setup code` |
| See every command | `~/agnti/setup help` |

An update that can't be built goes back to the version you had. A page of AGNTI that was open loads the new version by itself, and waits while you have something typed. When a new version keeps your notes in a new way, AGNTI first makes a copy in the same folder, with a name that starts `record-before-update`.

## Settings

All of them are listed in the app under **System**, **Settings**, and the everyday ones can be changed there. The rest are lines in `~/.agnti-data/settings.env`, and [this page](../SETTINGS.md) has every one. Change the file and run `~/agnti/setup`.

To keep your notes in another folder, start with `AGNTI_DATA_DIR=/your/folder ~/agnti/setup`. It is remembered.

An update takes you to the newest version that was given out. What is still being worked on waits for the next one. **System** in the app says which version you have.
