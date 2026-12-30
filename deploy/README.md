# deploy

Templates, for running AGNTI in a way that `setup` does not. Nothing here is needed after `setup`. Copy a file, put your own values in the copy, and never commit it.

| In `record/` | What it is |
|---|---|
| `record.env.example` | Every setting the server reads, with what it does |
| `chat.env.example` | The few of them for a model on the same computer |
| `agnti-record.plist.example` | Keeps the server running on a Mac |
| `agnti-backup.plist.example` | Backs the notes up every night on a Mac |
| `import-pack.sh` | Loads a [Project Pack](../docs/PACKS.md) into the folder that `AGNTI_DATA_DIR` names |
