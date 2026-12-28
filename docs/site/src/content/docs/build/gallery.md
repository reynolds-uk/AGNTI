---
title: Gallery
description: Every screen in every state, with made-up data and no server.
sidebar:
  order: 6
---

The gallery shows every surface in every designed state on one page. It draws the real components with made-up data, answers their calls from a small fake fetch, and never contacts the Record machine. Use it to look through the whole app in a few minutes in Light and Dark, at phone and desk widths.

## Open it

Start the web app and go to `/gallery`. The page works signed in or signed out. While it is open, the app makes no call to the server, and leaving the page puts the real `fetch` back.

## Add a surface

A surface has two files in `apps/web/src/gallery/`, and the page finds every `*-entries.tsx` file there.

1. Put `<surface>-data.ts` beside the others. Define `GalleryReply`, `Reply` and `GalleryState` in that file and export `const states: GalleryState[]`.
2. A `GalleryState` has `surface`, `state`, an optional `note`, and `replies`.
3. Each key of `replies` is a method, a space and a path prefix, such as `"GET /api/today"`. The longest matching key wins.
4. Each reply is `{ status, body }`, `{ fail: true }` for a failed network call, or `{ wait: true }` for a call that never answers.
5. Put `<surface>-entries.tsx` beside the data file and export `const entries`, one item per state.
6. Each entry spreads its state and adds `render: () => ...` drawing the real component from the app, never a copy of it.
7. A component that fetches for itself is drawn as it is; the gallery page answers its calls from `replies`.
8. A component that takes props is given made-up props built from the same data.
9. Add a test that passes every state's made-up reply through the surface's model and shows it reaches the named state.
10. Do not import one surface's files from another surface. All names, text and numbers in the data must be invented.
