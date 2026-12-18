---
title: Knowledge packs
description: "What a knowledge pack is and how one is loaded, from what the code does today."
sidebar:
  order: 5
---

A knowledge pack is a folder that holds a project's knowledge as plain files: a `pack.json` manifest and the Markdown files the manifest lists. You can carry the folder between machines without a model or a network connection. Loading a pack copies its items into the record on the Record machine.

For the record it writes into, see [The record](/use/record/). For projects, see [Projects](/use/projects/).

After signing in, the app can list loaded packs by name, with file and item counts and when each was last loaded, without showing any item text.

## The shape of a pack

A pack folder holds `pack.json` and the Markdown files named in it. The manifest has these fields:

| Field | Required | What it says |
|---|---|---|
| `packVersion` | yes | Must be `1`. |
| `name` | yes | The pack's name, 1 to 80 characters. |
| `project` | no | A project name, 1 to 80 characters. When given, loaded items join that project, which is created if it does not exist. |
| `life` | yes | `"work"` or `"personal"`. |
| `confidential` | yes | `true` or `false`. Loaded items take this flag. |
| `files` | yes | A list of 1 to 500 file entries. |

Each file entry has a `path` and a `kind`:

- `path` ends with `.md`, is at most 200 characters, and must not start with `/`, contain a backslash, contain `..`, or appear twice.
- `kind` is `note`, `decision`, `fact` or `commitment`.

No other keys are allowed on the manifest or on a file entry.

Here is a made-up example. `pack.json`:

```json
{
  "packVersion": 1,
  "name": "Garden Room",
  "life": "personal",
  "confidential": false,
  "files": [{ "path": "notes.md", "kind": "note" }]
}
```

And `notes.md`:

```markdown
- The garden room faces south.
- Use cedar cladding for the garden room.
```

In a Markdown file, each list item starts with `- `. A line indented by two or more spaces continues the item above. Other lines end the current item. A file must be a regular file inside the pack folder: symbolic links are refused. Each file may be at most 1 MB, and the whole pack at most 20 MB.

## Loading a pack today

Loading is a command you run on the Record machine. Both folders must sit outside a git working copy. The pack folder and the data folder are never created or changed over the network:

```
node apps/server/src/packs/cli.ts <pack folder> <data folder>
```

For example, with a pack folder called `garden-room` and a data folder called `record-data`:

```
node apps/server/src/packs/cli.ts garden-room record-data
```

The command checks `pack.json`, reads the pack files, opens the record in the data folder, and imports the pack. The command prints only counts, never an item's text:

```
pack <name>: <files> files, <items> items, <skipped> unchanged
```

It exits with 0 on success and 1 with a plain message on any error. Errors include a missing or invalid manifest, a missing or unsafe file, a folder inside a git working copy, and a pack that is too large.

Each loaded item keeps its place: the pack file and line it came from. The load is safe to run again. Files whose contents have not changed since the last load are skipped, and the count line shows how many were unchanged.

The command uses only local files and opens no network connection. See [Security](/reference/security/) for the repository's security model.

The repository's invented sample pack is `packs/sample/`. You can try the command with it:

```
node apps/server/src/packs/cli.ts packs/sample <data folder>
```

## Checking a pack

To check a pack folder without loading it, run:

```
node apps/server/src/packs/cli.ts check <pack folder>
```

The command checks `pack.json` and reads the pack files. It prints the same count line and then either `ready to load` or a `problem:` line. It exits with 0 when the pack is ready and 1 otherwise. It does not open the record.

## Exporting a project as a pack

To write a project back out as a pack folder, run:

```
node apps/server/src/packs/cli.ts export <project> <out folder> <data folder> [--confidential]
```

The command writes `notes.md`, `decisions.md`, `facts.md`, `promises.md` and `pack.json` into the output folder. It leaves out retracted and superseded records, and it leaves out confidential records unless you pass `--confidential`. The manifest's `confidential` flag is `true` when at least one exported item is confidential.

The output folder and the data folder must sit outside a git working copy. If the output folder already exists it must be empty. The command prints only counts, never an item's text:

```
project <project>: <files> files, <items> items written
```

The file count includes `pack.json`. It exits with 0 on success and 1 with a plain message on any error.

## What is planned

- Loading a pack from a screen or web route is **Planned**.
- Automatic reloading, watching the pack folder for changes, is **Planned**.
- Loading a pack from a remote address or through a model is **Planned**.

Until then, the command above is the only way to load a pack.

## Where this is in the code

- `packages/shared/src/pack.ts` checks the manifest against these rules.
- `apps/server/src/packs/read-pack.ts` reads the folder, fingerprints each file and collects its list items.
- `apps/server/src/packs/import.ts` writes the items into the record and skips unchanged files.
- `apps/server/src/packs/cli.ts` is the command that ties the steps together, including checking and exporting a pack.
- `apps/server/src/packs/export.ts` writes a project back out as a pack folder.
- `docs/PACKS.md` is the shorter developer note about packs.

<!-- checked against the code: 17th December -->
