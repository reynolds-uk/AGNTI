---
title: Gallery
description: The app's surfaces in their states, with made-up data and no server.
sidebar:
  order: 6
---

Use the gallery to see and review every state of every screen without signing in or making data. It draws the real components with made-up data, answers their calls from a small fake fetch, and never contacts the Record machine.

## Open it

Start the web app and go to `/gallery`. The gallery opens on the overview sheet. The page works signed in or signed out. While it is open, the app makes no call to the server, and leaving the page puts the real `fetch` back.

## Views

Overview: the page draws every surface once, in its lead state (the busiest or most telling one), in its own small frame with the surface and state names under it. Each frame is shown at a phone's width by default whatever the window's size; Width switches the frames between phone and desk, and Theme changes the whole sheet between Light and Dark. The frames load as they scroll into view, and choosing one opens all of that surface's states. Print prints the sheet four to a row with the gallery controls left off.

Every drawn surface shows each state it can be in. Common states include loading, empty, one, many, a failure and offline; a surface's data file lists its true states.

The **Account** surface, in `small-data.ts` and `small-entries.tsx`, draws the real account sheet (`AccountSheet` in `apps/web/src/account-sheet.tsx`) with made-up rows, version, theme and factory data, in each state its model can be in.

Every view draws each state in its own small frame the gallery writes itself, with no address of its own, so the app's "nobody may frame this" header stays as strict as it is. The frame's name carries the state it draws.

One state at a time: choose a surface and state from the lists or the phone pickers, or use the left and right arrow keys outside a field. Previous and next step across every state in order. Width changes between phone and desk, and Theme changes between Light and Dark.

All states: choose a surface and the page draws all of its states in a grid, each at phone width whatever the window's size, under its state name and note. Each state is drawn in its own frame with its own made-up replies, so one state's network never mixes with another's.

## Link to a state

The address always carries what is shown, so it can be copied, linked and reloaded:

```
/gallery?surface=Today&state=Quiet%20day&view=one&theme=light&width=phone
```

- `surface` is the surface name, such as `Today` or `Job detail`.
- `state` is the state name, such as `Quiet day`.
- `view` is `overview`, `one` or `all`. With no `view` word, the gallery opens on the overview sheet.
- `theme` is `light` or `dark`.
- `width` is `phone` or `desk`. `view=all` always uses phone width.
- Add `bare=1` to draw only that one state with no gallery chrome, as the overview and All states frames do.

A missing word is filled in with the first state and the usual defaults. An unknown surface or state shows a plain Not found message with a link back to the gallery.

## Add a surface

A surface's made-up data and entries live in a data file and an entries file in `apps/web/src/gallery/`; the page finds every `*-entries.tsx` file there, and a few small surfaces share one pair.

1. Put `<surface>-data.ts` beside the others. Define `GalleryReply`, `Reply` and `GalleryState` in that file and export `const states: GalleryState[]`.
2. A `GalleryState` has `surface`, `state`, an optional `note`, an optional `lead` and `replies`. Mark exactly one state per surface with `lead: true`: the overview draws that state for the surface.
3. Each key of `replies` is a method, a space and a path prefix, such as `"GET /api/today"`. The longest matching key wins.
4. Each reply is `{ status, body }`, `{ fail: true }` for a failed network call, or `{ wait: true }` for a call that never answers.
5. Put `<surface>-entries.tsx` beside the data file and export `const entries`, one item per state the gallery draws.
6. Each entry spreads its state and adds `render: () => ...` drawing the real component from the app, never a copy of it.
7. A component that fetches for itself is drawn as it is; the gallery page answers its calls from `replies`.
8. A component that takes props is given made-up props built from the same data.
9. Add a test that passes every state's made-up reply through the surface's model and shows it reaches the named state.
10. Do not import one surface's files from another surface. All names, text and numbers in the data must be invented.

Where a screen takes a clock (`now`), pass a fixed made-up date from the data, never today's date: the gallery keeps its own clock so every state stays on its made-up day.

*Checked against the code on the 28th of December 2026.*
