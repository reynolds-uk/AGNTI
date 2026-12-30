# Project Packs

A Project Pack is a folder holding a project's knowledge as plain files: a `pack.json` manifest and the Markdown files it lists. The manifest must have `packVersion` set to `1`, a non-blank `name` of 1 to 80 characters, a `life` of `work` or `personal`, `confidential` as true or false, and a `files` list of 1 to 500 entries. An optional `project` gives a project name of 1 to 80 characters. Each file entry has a `path` and a `kind` (`note`, `decision`, `fact` or `commitment`). A path is at most 200 characters, does not start with `/`, contains no backslash or `..`, ends with `.md`, and appears only once. Unknown keys are problems.

A pack file must be a regular file inside the pack folder: symbolic links and paths that resolve outside the folder are refused. Each file is at most 1 MB and the pack is at most 20 MB in all.

Each list item in a Markdown file starts with `- `; lines indented by two or more spaces continue the item above. Any other line ends the current item.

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

A pack lives on the Record machine, outside every repository. The record's data folder must also be outside every repository. The loader reads the pack folder and writes the record into the data folder; it opens no network connection, so the owner's data never leaves the Record machine.

## Checking a pack first

Run the command on the Record machine:

```
node apps/server/src/packs/cli.ts check <pack folder>
```

It checks `pack.json` and reads the pack without opening any record, so nothing is written. An item that is too long to load is named by its file and line. It prints the pack's name and counts, then either `ready to load` or one `problem: <message>` line for each problem:

```
pack <name>: <files> files, <items> items
<path>: <items> items, <lines> lines left out because they do not start with "- "
ready to load
```

The middle line appears once for each file that lost lines, such as a heading or a paragraph. A pack with `"readAs": "notes"` says `because they are not bullet points or numbered lines` instead.

It prints only counts and file names, never an item's text. It exits with 0 when the pack is ready and 1 when there are problems.

## Loading a pack

Run the command on the Record machine:

```
node apps/server/src/packs/cli.ts <pack folder> <data folder>
```

It checks `pack.json`, reads the pack, opens the record in the data folder, and imports the pack. It prints only counts and file names, never an item's text:

```
pack <name>: <files> files, <items> items, <skipped> unchanged
```

It then prints the same line as the check for each file that lost lines, unless every file was unchanged.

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

The data folder must also be outside every git working copy. It exits with 0 on success and 1 with a plain message on any error.

It leaves out items that have been taken back, items that have been superseded, and confidential items unless `--confidential` is given.

<!-- checked against the code: 17th December -->
