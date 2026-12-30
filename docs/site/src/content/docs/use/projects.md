---
title: Using Projects
description: "Making a project, Work or Personal, and what a project holds today."
sidebar:
  order: 4
---

A project is one of the things you are working on. The record keeps each project
apart, so its items can point at it. The Projects screen lists your projects and
lets you add one. Choosing a project opens its own page.

## What a project is today

A project has a name, a part of your life (**Work** or **Personal**) and the time
it was created.

The record stores the name, the part of life and the creation time. A record can
point at a project: **Add a note** offers a **Project** choice and saves the
note to the chosen project, with **No project** keeping it on its own. An item
is moved to another project from the item reader's **Correct** sheet; a promise
is not moved. An item moves only between projects of the same kind, Work or
Personal: the server refuses any other move in plain words, and an item in no
project may be filed in either. A job has a project field in the record, but no screen or command
sets it yet.

On the Projects screen, projects are grouped under **Work** and **Personal**
headings, each with its count of projects. Each row shows the project's name and
a line such as `4 items, last changed today`.

## All your projects at once

Under each name the row says where the project stands: **Now**, **Stuck** and
**Next**, one line of each, out of [the page an AI wrote of it](#where-it-stands).
What asks for you is on yellow: promises that are due, and two notes that do not
agree. In each group the projects that need you come first, then the ones that are
stuck, then the one you touched last. One sentence over the list counts them.

**Read them all** has the AI you chose read every project that has something new,
one after another, and it goes on if you leave the page. Before you press it, the
page says how many it would read, who reads them and where their notes go. Until
they were read once it is the main button here. Later it is called **Bring up to
date**. If the AI cannot answer for one project,
or you choose another AI meanwhile, the rest are left as they are.

**Ask about all of them** opens Chat on everything you keep, with no project chosen.

The record also keeps each project's counts of current items by kind (`fact`,
`decision`, `commitment` and `note`) and their total. An item is current when it
has not been taken back with Undo, is not superseded and is not confidential. A
replacement saved by supersede stays in the old item's project unless another
project is given.

Under the projects, **Bring in notes** opens the sheet that [brings in notes you
already have](/use/bring-in-notes/).

While the projects load, the screen shows loading rows after a short moment. If they cannot
load, it says **Couldn't load your projects**, gives the reason and offers **Try
again**. When there are no projects yet, it says **No projects yet** and what a
project is for, and offers **Bring in notes you already have**, **Look around
with the sample** and **Add a project**. When you are offline, a saved list shows with `As
of <time>. You are offline.`; with no saved list the screen says **You're
offline**, and its **Try again** button is disabled with **You're offline** as
the reason.

## A project's page

Choosing a project row opens its own page at `/projects/<id>`. An old link of
the form `/projects?project=<id>` opens the same page. At the top of the page,
under the title, a small **Projects** control with a left chevron returns to the
Projects list; its accessible name is **Back to Projects**. On the right of that
line is **Rename**, whose visible word and accessible name are both **Rename**;
it opens the **Rename project** sheet. **Rename** shows once the page has
loaded, and **Projects** stays there while the page loads, when it cannot load
and when you are offline. The page has the project's name as its title, then
its part of life and when it last changed, such as `Work · Last changed today`.
Under the top line, one row holds four actions: **Ask**, **Note**, **Job**, and
**Find**, a magnifier icon at the right end of the row. **Ask** is the primary
action; the other three are quiet. The actions keep their fuller words as their
accessible names:

- **Ask** (accessible name **Ask about this project**) opens Chat inside this
  project. The line above the composer says `Asking in <project name>`, and the
  answer and its sources come from this project alone. The clear control beside
  that line, **Ask the whole record**, returns to the whole record.
- **Note** (accessible name **Add a note to this project**) opens the **Add a
  note** sheet with this project already chosen. If a draft is already being
  written for another project, the sheet keeps that draft and says which
  project it is for, so you can choose. When the note is saved, the page reads
  again and its list and counts show it without leaving the page.
- **Job** (accessible name **New job for this project**) opens the **New job**
  sheet on the **Summarise a project** starter, filled with the project's name.
  It is there only where a second computer for jobs is set up.
- **Find** (accessible name **Find in this project**), the icon at the right
  end of the row, opens Search with this project's chip already chosen and the
  search box focused. The first search is narrowed to the project; clearing the
  chip widens it to every project. Closing Search returns to the project's
  page.

On a desk, a job, a note or **Rename** opens as a panel beside the page, with the
same room for one or two panels as [Work](/use/work/).

The actions share one row, each at least 44 px high. When offline **Ask**,
**Note**, **Job** and **Find** are disabled with **You're offline** as the
reason. **Rename** stays available, and its sheet says **A project can't be
renamed until you're back online.** with **Save** disabled.

The page shows the counts line, such as `4 items: 1 fact, 1 decision, 1 promise,
1 note`, listing only kinds that have items in the order fact, decision, promise,
note. When the project has nothing yet, the counts line says `No items yet.` and
the page says **Nothing here yet** and that items, promises due and jobs for this
project show here when added. A row under it, **Bring in notes**, opens that
sheet with this project already chosen.

The sample project's page also has a card that says everything in it is made up,
with **Take it out**; see [The sample pack](/use/packs/#the-sample-pack).

## Where it stands

At the top of a project's page AGNTI can say where it stands: what the project is for, what is going on **now**, what is **stuck**, what comes **next** and what was **decided**. Two things that do not agree, such as a new note that goes against a decision, stand first on yellow with a button to each note.

Press **Write it** the first time. The page says before you do who writes it and where the notes go for that: the AI you chose for Chat, when it [may read your notes](/run/your-ais/), and the local AI when it may not. It takes a minute or two and goes on if you leave the page. Later, the line under it says when it was written, by whom, from how many notes and questions, and how much is new since. **Bring up to date** has it written again.

- **Each line rests on something.** It opens the note it came from. A line the AI wrote that names no note or conversation it was shown is thrown away, so a line can be missing, but none is there without a source. An AI can still read a note wrongly: open the note when it matters.
- **What it reads.** The project's notes and what was said in Chat inside the project, the newest first: up to 20,000 words for an AI on a plan or a key, and up to 1,800 for the local one. Never a confidential item, and never what was said to another AI.
- **When a note changes.** A line goes as soon as a note it names is replaced. All of it goes when anything the AI read for it is taken back, made confidential or deleted with its conversation, because an AI can repeat a note and name another. Have it written again then.
- **By itself.** Once you have had it written, it is written again at most once a day, by the same AI, and only when something is new. An AI that is paid for by use, or that does not say how it is paid for, is never asked by itself.

What it says goes with every question you ask in that project, whichever AI answers and may read your notes.

## The rest of the page

The page has up to three groups, each with its true count and at most
five rows at first:

- **Due**: the project's promises with a due day that are not marked done, earliest first. A row shows
  the promise's words and `Due today` or `Due <day>`, such as `Due the 17th`; a
  late promise also carries an **Overdue** tag.
- **Recent**: the project's current items, newest first. A row shows the item's
  words and its kind, date as `Added <day>` and source title. **Show all** loads
  up to 200 current items and **Show fewer** folds them back.
- **Jobs**: the project's running and waiting jobs, with the job's title, its
  status as a tag and its kind, **Build** or **Research**.

When a group has more than five rows it has **Show all**, and **Show fewer**
once opened. Each row opens what it shows: a **Due** or **Recent** row opens
that item in the item reader, the same way a search result does, and a **Jobs**
row opens that job's detail. Every row ends with a chevron, is at least 44 px
high and is reached by Tab in the order shown. Closing the item reader or the
job's detail returns to the project's page at the scroll position you left.

## Rename a project

1. Open the project's own page.
2. In the top line under the title, choose **Rename** on the right. The sheet
   is titled **Rename project** and has a **Name** field filled with the current
   name, plus **Save** and **Cancel**.
3. Type a new name and choose **Save**.

The name must be 1 to 80 characters after spaces at the start and end are
removed. **Save** stays off while the name is unchanged, empty or over 80
characters, with the reason under the field: **Enter a new name**, **Enter a
name first** or **Keep the name to 80 characters or fewer**. If another project
already has the name, the sheet keeps what you typed and shows the server's own
words under the field: `A project with that name already exists.` When you
are offline, the sheet says **A project can't be renamed until you're back
online.** and **Save** is disabled with **You're offline** as the reason.

When the name is saved, the sheet closes and the page's title changes to the
new name without a reload. The Projects list shows the new name too. The
browser tab's title stays `Project · AGNTI`, whatever the project is called.
Nothing else on the page moves: its counts, promises, items
and jobs stay where they are. A draft note being written for the project on
this device shows the new name the next time **Add a note** opens. Only the
name changes; the project keeps its Work or Personal choice and its items.

While the page loads it shows loading rows labelled **Loading project**. If it
cannot load, it says **Couldn't load this project**, gives the reason and offers
**Try again**. When offline, a saved copy shows with `As of <time>. You are
offline.`; with no saved copy the page says **You're offline**, and its **Try
again** button is disabled with **You're offline** as the reason.

## Make a project

1. Open the Projects screen.
2. Open the add form: on a desk screen choose **Add project** in the top bar; on
   a phone the top bar has a plus button labelled **Add project**. The sheet is
   titled **Add a project**.
3. Type a name. The field is focused when the form opens.
4. Choose **Work** or **Personal** under **Part of your life**. Work is chosen at
   first.
5. Choose **Add project**.

The form follows these rules:

| Rule | What happens |
|---|---|
| Name length | The name must be 1 to 80 characters. Spaces at the start and end are removed before the name is saved. An empty name or a name over 80 characters is refused with 400 and `Name must be 1 to 80 characters`. So is a shorter name made of so many joined emoji that it is over the 200 code points the record can hold. |
| Name required | The form's **Add project** button stays disabled while the name is empty or only spaces, with **Enter a name first** as the reason. |
| Unique name | Two projects cannot have the same name, after spaces are removed. The server refuses a duplicate with 409 and `A project with that name already exists.` |
| Part of life | The choice is **Work** or **Personal**, sent as `work` or `personal`. The server refuses any other value with 400 and `life must be work or personal`, and the database refuses anything else. |
| Offline | The form's **Add project** button is disabled with **You're offline** as the reason, and the form says **A project can't be added until you're back online.** |
| Saving | The button shows that it is waiting. If saving fails, the error appears under the name field and is announced to a screen reader. |

When the project is saved, the form closes, the list reloads, the name field is
cleared and the screen announces **Project added.**

## What the record answers about projects

Every project address needs sign-in. Without a session the server answers 401
with `sign in first` and saves nothing.

| Address | What it answers |
|---|---|
| `GET /api/projects` | The projects in name order, each with its `id`, `name`, `life`, `counts` of current items by kind and `total`. The project the sample left empty is not among them. |
| `GET /api/projects/:id` | One project's page: the project with its counts, its promises with a due day that are not marked done, earliest first, the five newest current items, its running and waiting jobs, `lastChanged`, and the `zone` of the computer that AGNTI runs on, whose day decides what is due. `sample` is `true` while the project holds the sample. |
| `GET /api/projects/:id/items` | One project with its counts and up to 200 of its current items, newest first, each with its source. |
| `GET /api/projects/:id/brief` | Where the project stands: its `lines`, each with its `part` and the items it rests on, who wrote it and when, how much is new since, and who would write it now. The same is in `brief` on the project's page. |
| `POST /api/projects/:id/brief` | Has it written, and answers `202` at once. It is refused with 409 while another project's is being written, when no AI can write it and when there is nothing to read. |
| `POST /api/projects` | Makes a project from a name and `work` or `personal`, and returns `201` with its `id`. |
| `PUT /api/projects/:id` | Renames a project from `{ "name": … }`, 1 to 80 characters. It returns `200` with its `id` and `name`; the same name again is not an error. A name another project has is refused with 409 and `A project with that name already exists.`, and an unknown project is refused with 404 and `no such project`. |
| `GET /api/search?q=&project=` | Searches items across all projects when `project` is absent; with a project number, searches only that project. |

An unknown project number, whether in a project address, in a search's `project`
value or when saving a record, is refused with 404 and `no such project`, and
saves nothing.

## Before a typed name is discarded

If you type a name and then close the form, the screen asks first:

> Discard this project?
>
> The name you typed will not be kept.

Choose **Discard** to close the form and clear the name. Choose **Keep editing**
to return to the form with your name still there.

If the name field is empty or holds only spaces, closing the form does not ask.

## Loaded packs

Below the projects, the Projects screen has a **Packs** section. It lists the
packs that are loaded in the record, by name, each with its counts: `N items from
M files · last loaded <day>`. It shows names and counts only, never the text of
an item. Choosing a pack row opens a sheet with the pack's name, how many files
and notes it holds, when it was last loaded, and a line saying to ask Chat about
the pack's subject so answers show the pack as their source.

While the packs load, the section shows loading rows. When no pack is loaded, the section is
not shown; see [Knowledge packs](/use/packs/) for how to load one. If
the packs cannot load, it says **Couldn't load your packs** with the reason and
offers **Try again**. When you are offline, a saved list shows with
`As of <time>. You are offline.`; with no saved list it says **You're offline**
and its **Try again** button is disabled with that reason.

When a loaded pack names a project, its items join that project, which is created
if no project has that name. Each pack file becomes a source titled `<pack
name>/<file path>` with kind `pack`, and the project's items show each pack item
with that source. A pack with no project leaves its items with no project.

## Not yet

These parts are **Planned** and not switched on in the screens:

- changing whether a project is Work or Personal;
- removing a project;
- creating a job inside a project — **New job for this project** fills the New
  job sheet from the project summary, but the job is saved with no project;
- filtering jobs by project — the Search sheet offers its own project control
  after a search;
- moving a job from one project to another.

## Where this is in the code

- The Projects screen, its add form, the discard dialog and the Packs section: `apps/web/src/screens/Projects.tsx`
- Where a project stands: `apps/web/src/project-brief.tsx`, `apps/server/src/brief/keeper.ts` and `apps/server/src/brief/project-brief.ts`
- A project's own page: `apps/web/src/project-page.tsx` and `apps/web/src/project-page-model.ts`
- The Rename a project sheet and its rules: `apps/web/src/project-rename.tsx` and `apps/web/src/project-rename-model.ts`
- The projects addresses, the old `?project=` link and opening Search from a project: `apps/web/src/App.tsx`, `apps/web/src/project-page-model.ts`, `apps/web/src/route-model.ts` and `apps/web/src/screens/Search.tsx`
- The Projects screen states, row words and item words: `apps/web/src/projects-model.ts`
- The Add a note sheet draft and remembered project name: `apps/web/src/capture-model.ts`
- The button that opens the add form: `apps/web/src/App.tsx`
- The project addresses, page read, rename, counts, items, search filter and refusals: `apps/server/src/http/server.ts`
- The project page read: `apps/server/src/record/project-page.ts`
- Project counts, project items, renaming and supersede keeping the project: `apps/server/src/record/record.ts`
- The rules for a project's name length and trimming: `apps/server/src/http/input-limits.ts`
- The projects table and its rules for unique names, Work or Personal and creation time: `apps/server/src/record/schema.ts`
- The Packs section wording and the summary line for each pack: `apps/web/src/packs-model.ts`
- The list of loaded packs: `apps/server/src/packs/list.ts`
- How a pack joins a project and writes its items: `apps/server/src/packs/import.ts`
- The project journey tests: `apps/server/test/journey-projects.test.ts` and `apps/server/test/project-page-route.test.ts`

See also [Concepts](/start/concepts/), [Using the record](/use/record/) and [Using Work](/use/work/).

*Checked against the code on the 29th of December 2026.*
