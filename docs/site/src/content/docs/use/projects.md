---
title: Using Projects
description: "Making a project, Work or Personal, and what a project holds today."
sidebar:
  order: 4
---

A project is one of the things you are working on. The record keeps each project apart, so its records and jobs can point at it. The Projects screen lists your projects and lets you add one.

## What a project is today

A project has three things:

- a name;
- a part of your life, either Work or Personal;
- the time it was created.

The record stores the name, the part of life and the creation time. A record can point at a project, and so can a job. On the Projects screen, each row shows the project's name and whether it is Work or Personal.

## Make a project

1. Open the Projects screen.
2. Choose **Add a project**. If there are no projects yet, the screen also offers this button.
3. Type a name. The field is focused when the form opens.
4. Choose **Work** or **Personal** under **Part of your life**. Work is chosen at first.
5. Choose **Add project**.

The form follows these rules:

| Rule | What happens |
|---|---|
| Name length | The name must be 1 to 80 characters. Spaces at the start and end are removed before the name is saved. |
| Name required | The **Add project** button stays disabled while the name is empty. |
| Unique name | Two projects cannot have the same name. The database enforces this. |
| Part of life | The value is either Work or Personal. Anything else is refused. |
| Offline | The button is disabled, and the screen says you are offline. |
| Saving | The button shows that it is waiting. If saving fails, the error appears under the name field. |

When the project is saved, the form closes and the list reloads. The name field is cleared. A project name can be up to 80 characters long.

## Before a typed name is discarded

If you type a name and then close the form, the screen asks first:

> Discard this project?
>
> The name you typed will not be kept.

Choose **Discard** to close the form and clear the name. Choose **Keep editing** to return to the form with your name still there.

If the name field is empty or holds only spaces, closing the form does not ask.

## Loaded packs

Below the projects, the Projects screen has a **Packs** section. It lists the packs that are loaded in the record, with each pack's name and its counts: how many items came from how many files, and when the pack was last loaded. It shows names and counts only, never the text of an item.

When no pack is loaded, the section says that packs are loaded on the Record machine with a command. If the list of packs cannot be loaded, the section is not shown.

## What a project does not do yet

These parts are **Planned**:

- renaming a project or changing whether it is Work or Personal;
- removing a project;
- a project detail screen that shows its records and jobs;
- filtering the record or jobs by project;
- moving a record or job from one project to another.

Today, choosing a project row only marks it as selected on the list. It does not open a detail screen.

## Where this is in the code

- The Projects screen, its add form and the discard dialog: `apps/web/src/screens/Projects.tsx`
- The projects table and its rules for name length, unique names and Work or Personal: `apps/server/src/record/schema.ts`
- The Packs section wording and the summary line for each pack: `apps/web/src/packs-model.ts`

See also [Concepts](/start/concepts/), [Using the record](/use/record/) and [Using Work](/use/work/).

<!-- checked against the code: 18th December -->
