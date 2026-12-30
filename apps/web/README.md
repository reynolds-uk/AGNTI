# apps/web

The web app, in React, for phone and desk, light and dark. It has four screens in its tab bar, Today, Chat, Projects and Work, and a fifth, System. [AGENTS.md](../../AGENTS.md) says how to add a screen.

| In `src` | What it is |
|---|---|
| `App.tsx`, `route-model.ts` | The frame round every screen, and which address opens what |
| `screens/` | The first screens. The others are files beside it, loaded when they are opened (`lazy.tsx`) |
| `*-model.ts` | The rules and words of a screen, without React, so that Node can test them |
| `api.ts` | The calls to `apps/server`. Some parts have a file of their own, such as `ais-api.ts` |
| `tokens.css`, `ui.tsx`, `overlays.tsx` | The design system: colours and sizes, components, and what floats above the page |
| `dates.ts` | Every date on the screen |
| `gallery/` | The screens in their many states, with made-up data. Open `/gallery` in a running copy |

`npm run build:web` in the repository's folder builds it into `dist/`, which the server serves. [Developing](../../docs/DEVELOPING.md) says how to see a change as you make it.
