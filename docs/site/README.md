# The old documents area

**These pages are old and no longer kept up. Read [the guide](../guide/README.md) instead**, which is also at [agnti.ai/docs](https://agnti.ai/docs). For the code, start at [AGENTS.md](../../AGENTS.md).

The folder stays because tests still read it:

| Page, in `src/content/docs` | Read by |
|---|---|
| `run/configuration.md` | `apps/server/test/settings-registry.test.ts` and `tools/settings.test.mjs`, so a new setting still needs a row there |
| `run/export.md` | `apps/web/test/record-out.test.ts` |
| `start/how-it-fits.md` | `apps/server/test/system-parts.test.ts` |
| `use/shortcuts.md` | `apps/web/test/shortcuts-list.test.ts` |
| All of them | `tools/checks/test/docs-*.test.mjs` and `tools/docs-links.mjs`, for links, paths and commands |

It is built with Astro and Starlight, has its own `package.json` and lockfile, and is no part of the app: `npm ci` and `npm run build` in this folder.
