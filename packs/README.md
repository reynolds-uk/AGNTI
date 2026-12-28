# packs

Project Packs hold a project's context as plain files. See [docs/PACKS.md](../docs/PACKS.md) for the pack format, where a pack lives, and how to load one onto the Record machine. Only the invented sample pack belongs in this repository; real packs hold real knowledge and are never committed. In `.gitignore`, `/packs/*` ignores every entry in this folder except `README.md` and the `sample/` folder.

`packs/sample/` is an invented pack. **Look around with the sample** on Today loads it, and its project's page takes it out again. It must stay at this path: `apps/server/src/packs/sample.ts` names it. To try the import commands with it instead: the loader refuses a folder inside a repository, so copy it out first:

```
cp -r packs/sample ~/agnti-sample
node apps/server/src/packs/cli.ts check ~/agnti-sample
node apps/server/src/packs/cli.ts ~/agnti-sample <data folder>
```

<!-- checked against the code: 28th December -->
