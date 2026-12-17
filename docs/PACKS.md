# Project Packs

A Project Pack is a folder holding a project's knowledge as plain files: a `pack.json` manifest and the Markdown files it lists. The manifest gives the pack's name, whether it belongs to work or personal life, whether its contents are confidential, and each file's path and kind (`note`, `decision`, `fact` or `commitment`). Each list item in a Markdown file starts with `- `; indented lines continue the item above.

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

And `notes.md`, with two items:

```markdown
- The garden room faces south.
- Use cedar cladding for the garden room.
```

## Where a pack lives

A pack lives on the Record machine, outside every repository. The record's data folder must also be outside every repository. The loader reads the pack folder and writes the record folder there; it opens no network connection, so the owner's data never leaves the Record machine.

## Checking a pack first

Run the command on the Record machine:

```
node apps/server/src/packs/cli.ts check <pack folder>
```

It checks `pack.json` and reads the pack without opening any record, so nothing is written. It prints the pack's name and counts, then either `ready to load` or one `problem: <message>` line for each problem:

```
pack <name>: <files> files, <items> items
ready to load
```

It prints only counts, never an item's text. It exits with 0 when the pack is ready and 1 when there are problems.

## Loading a pack

Run the command on the Record machine:

```
node apps/server/src/packs/cli.ts <pack folder> <data folder>
```

It checks `pack.json`, reads the pack, opens the record in the data folder, and imports the pack. It prints only counts, never an item's text:

```
pack <name>: <files> files, <items> items, <skipped> unchanged
```

It exits with 0 on success and 1 with a plain message on any error, including when the pack folder or the data folder is inside a git working copy.

It is safe to run twice: files whose contents have not changed since the last load are skipped, and the count line shows how many were `unchanged`.

On the Record machine, `deploy/record/import-pack.sh <pack folder>` runs the same command with the service's data folder.

## Writing a project out

Run the command on the Record machine:

```
node apps/server/src/packs/cli.ts export <project> <out folder> <data folder> [--confidential]
```

It writes the project as a pack into the out folder, which must be empty and outside every git working copy, and prints only counts, never an item's text:

```
project <name>: <files> files, <items> items written
```

It leaves out items that have been taken back, items that have been superseded, and confidential items unless `--confidential` is given.
