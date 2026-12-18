# packs

Project Packs hold a project's context as plain files. See [docs/PACKS.md](../docs/PACKS.md) for the pack format, where a pack lives, and how to load one onto the Record machine. Only the invented sample pack belongs in this repository; real packs hold real knowledge and are never committed. In `.gitignore`, `/packs/*` ignores every entry in this folder except `README.md` and the `sample/` folder.

`packs/sample/` is an invented pack to try the import with: run `node apps/server/src/packs/cli.ts packs/sample <data folder>`.

<!-- checked against the code: 17th December -->
