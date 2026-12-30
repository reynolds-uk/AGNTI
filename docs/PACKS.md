# Project Packs

A Project Pack is a folder with a project's notes as Markdown files, and a `pack.json` that lists them. In the app, [Bring in what you have](guide/bring-in.md) does the same for a few files. The commands here are for a large folder, and for work on the code.

```json
{
  "packVersion": 1,
  "name": "Garden Room",
  "life": "personal",
  "confidential": false,
  "files": [{ "path": "notes.md", "kind": "note" }]
}
```

| In `pack.json` | What it is |
|---|---|
| `packVersion` | Always 1 |
| `name` | 1 to 80 characters |
| `project` | The project the notes go into, 1 to 80 characters. Can be left out |
| `life` | `work` or `personal` |
| `confidential` | `true` or `false`, for all of it |
| `readAs` | `notes` or `paragraphs`, for files that were written in another app. Can be left out |
| `files` | 1 to 500 of them, each with a `path` that ends in `.md` and a `kind`: `note`, `decision`, `fact` or `commitment` (a promise) |

Any other key is refused. So is a path that leads out of the folder, and a file that is a link. A file can be 1 MB, and all of them together 20 MB.

**What becomes a note.** Without `readAs`, each line that starts with `- ` does, with the lines under it that are indented by two spaces or more. With `notes`, every bullet point and numbered line does. With `paragraphs`, each paragraph and table row does too. The rest is left out, and each command says how many lines that was.

## A folder of notes you already have

```
node apps/server/src/packs/from-folder-cli.ts --folder ~/notes --project "My notes" --write
node apps/server/src/packs/cli.ts check ~/notes
node apps/server/src/packs/cli.ts ~/notes ~/.agnti-data
```

The first command writes a `pack.json` in the folder and changes none of the notes. Without `--write` it only shows it. Add `--paragraphs` to bring in paragraphs, `--confidential` to mark all of it confidential, and `--life work` for a work project. The second checks it and keeps nothing. The third loads it into AGNTI's data folder. Loading it again adds nothing twice: a file that has not changed is skipped.

Neither folder may be inside a git repository. The commands open no network connection, and print counts and file names, never the words of a note.

## Write a project out

```
node apps/server/src/packs/cli.ts export "My notes" ~/my-notes-pack ~/.agnti-data
```

The folder must be new or empty. Notes that were taken back or replaced are left out, and so are confidential ones unless you add `--confidential`. To take everything out, not one project, see [Take everything out](guide/export.md).
