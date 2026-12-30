# packs

A Project Pack is a project's notes as plain files. [Project Packs](../docs/PACKS.md) has the format and the commands.

`sample/` is a made-up pack, and the only one that belongs here. **Look around with the sample** on Today loads it, and its project's page takes it out again. It must stay in this place, because `apps/server/src/packs/sample.ts` names it. Real packs hold real notes: `.gitignore` leaves out everything else in this folder.

To try the commands with it, copy it out first, because a folder inside a repository is refused:

```
cp -r packs/sample ~/agnti-sample
node apps/server/src/packs/cli.ts check ~/agnti-sample
node apps/server/src/packs/cli.ts ~/agnti-sample ~/.agnti-dev
```
