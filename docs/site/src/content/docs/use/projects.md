---
title: Using Projects
description: "Making a project, Work or Personal, and what a project holds today."
sidebar:
  order: 4
---

A project is one of the things you are working on. The record keeps each project apart, so its records and jobs can point at it. The Projects screen lists your projects, lets you add one and shows a project's current items when you choose it.

## What a project is today

A project has three things:

- a name;
- a part of your life, either Work or Personal;
- the time it was created.

The record stores the name, the part of life and the creation time. A record can point at a project, and so can a job. On the Projects screen, each row shows the project's name, whether it is Work or Personal, and how many current items it holds.

The record also keeps each project's counts of current items by kind (`fact`, `decision`, `commitment` and `note`) and their total. An item is current when it has not been taken back with Undo, is not superseded and is not confidential. A replacement saved by supersede stays in the old item's project unless another project is given.

Choosing a project row opens its panel: a sheet from the bottom on a phone, and a side panel on the right on a desk. The panel shows the project's counts by kind, such as `4 items: 1 fact, 1 decision, 1 promise, 1 note`, then its current items, newest first. Each item shows its kind in words, its words, its date and its source title.

While the projects load, the screen shows a skeleton at once. If they cannot load, it says **Couldn't load your projects**, gives the reason and offers **Try again**. When there are no projects yet, it says **No projects yet**, says the record keeps each one apart and offers **Add a project**. While a project's items load, its panel shows loading rows. If the project has no current items, the panel says **No items yet** and offers **Close**. If the items cannot load, it says **Couldn't load the project**, gives the reason and offers **Try again**. When you are offline, the projects list and a project's panel say **You're offline**, and their **Try again** buttons are disabled with **You're offline** as the reason.

## Make a project

1. Open the Projects screen.
2. Open the add form. On a desk screen choose **Add project**; when there are no projects yet, the screen also offers **Add a project**. On a phone, the top bar has a plus button labelled **Add a project**.
3. Type a name. The field is focused when the form opens.
4. Choose **Work** or **Personal** under **Part of your life**. Work is chosen at first.
5. Choose **Add project**.

The form follows these rules:

| Rule | What happens |
|---|---|
| Name length | The name must be 1 to 80 characters. Spaces at the start and end are removed before the name is saved. An empty name or a name over 80 characters is refused with 400 and `Name must be 1 to 80 characters`. |
| Name required | The **Add project** button stays disabled while the name is empty, with **Enter a name first** as the reason. |
| Unique name | Two projects cannot have the same name, after spaces are removed. The server refuses a duplicate with 409 and `A project with that name already exists.` |
| Part of life | The value is Work or Personal; the database refuses anything else. |
| Offline | The button is disabled with **You're offline** as the reason, and the form says a project can't be added until you're back online. |
| Saving | The button shows that it is waiting. If saving fails, the error appears under the name field and is announced to a screen reader. |

When the project is saved, the form closes, the list reloads, the name field is cleared and the screen announces **Project added.**

## What the record answers about projects

Every project address needs sign-in. Without a session the server answers 401 with `sign in first` and saves nothing.

| Address | What it answers |
|---|---|
| `GET /api/projects` | The projects in name order, each with its `id`, `name`, `life`, `counts` of current items by kind and `total`. |
| `GET /api/projects/:id` | One project with its counts and its current items, newest first, each with its source. |
| `GET /api/projects/:id/items` | One project with its counts and its current items, newest first, each with its source. |
| `POST /api/projects` | Makes a project from a name and `work` or `personal`, and returns its `id`. |
| `GET /api/search?q=&project=` | Searches all projects and items with no project when `project` is absent; with a project number, searches only that project. |

An unknown project number, whether in a project address, in a search's `project` value or when saving a record, is refused with 404 and `no such project`, and saves nothing.

## Before a typed name is discarded

If you type a name and then close the form, the screen asks first:

> Discard this project?
>
> The name you typed will not be kept.

Choose **Discard** to close the form and clear the name. Choose **Keep editing** to return to the form with your name still there.

If the name field is empty or holds only spaces, closing the form does not ask.

## Loaded packs

Below the projects, the Projects screen has a **Packs** section. It lists the packs that are loaded in the record, with each pack's name and its counts: how many items came from how many files, and when the pack was last loaded. It shows names and counts only, never the text of an item.

When a loaded pack names a project, its items join that project, which is created if no project has that name. Each pack file becomes a source titled `<pack name>/<file path>` with kind `pack`, and the project's items show each pack item with that source. A pack with no project leaves its items with no project.

## What a project does not do yet

These parts are **Planned** and not switched on yet in the screens:

- renaming a project or changing whether it is Work or Personal;
- removing a project;
- a project's jobs — the panel shows the project's current items only, not its jobs;
- filtering the Search sheet or jobs by project — the server can limit search to one project, but the screens do not offer it yet;
- moving a record or job from one project to another.

Choosing a project row opens its panel with its current items; it does not open a separate page.

## Where this is in the code

- The Projects screen, its add form, the selected project's panel, the discard dialog and the Packs section: `apps/web/src/screens/Projects.tsx`
- The Projects screen states, row words and item words: `apps/web/src/projects-model.ts`
- The button that opens the add form: `apps/web/src/App.tsx`
- The project addresses, counts, items, search filter and refusals: `apps/server/src/http/server.ts`
- Project counts, project items and supersede keeping the project: `apps/server/src/record/record.ts`
- The rules for a project's name length and trimming: `apps/server/src/http/input-limits.ts`
- The projects table and its rules for unique names, Work or Personal and creation time: `apps/server/src/record/schema.ts`
- The Packs section wording and the summary line for each pack: `apps/web/src/packs-model.ts`
- The list of loaded packs: `apps/server/src/packs/list.ts`
- The project journey test: `apps/server/test/journey-projects.test.ts`

See also [Concepts](/start/concepts/), [Using the record](/use/record/) and [Using Work](/use/work/).

*Checked against the code on the 23rd of December 2026.*
