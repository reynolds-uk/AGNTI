# apps/web

The wrapper: Today, Chat, Projects and Work, on phone and desk, in Light and Dark.

| File | What it is |
|---|---|
| `src/tokens.css` | The design tokens. The only place a colour, size, radius or duration is written down |
| `src/App.tsx` | Sign-in, the header and the tab bar |
| `src/screens/` | One file per screen |
| `src/api.ts` | Talks to `apps/server` |
| `public/theme.js` | Sets Light or Dark before the first paint |

**Chat today:** what you say is kept in the record at once, with Undo for five minutes, and can be found again with its source. Answers from a model come with order A3.

Build: `npm run build:web` from the repository root. The server serves `dist/`.

<!-- checked against the code: 17th December -->
