# Take everything out

What you keep in AGNTI is yours. You can take all of it with you at any time, as plain files that open without AGNTI.

## Download everything

Open **System**, then **Status**. At the foot of the page, press **Download everything**. You get one file with the day in its name, such as `agnti-2027-01-03.zip`.

- **On a computer,** and in the browser of a phone, it goes to your downloads.
- **On an iPhone, with AGNTI on your Home Screen,** the phone's own sheet opens. Choose **Save to Files**. If the file took a while to make, press **Save the file** first.

Open the file, and it becomes a folder. On an iPhone, tap it in the **Files** app.

**Confidential** is off, so your confidential notes are left out, and the answers that rest on them. Turn it on to have them in the file as well. AGNTI does not encrypt the file: whoever gets it can read it.

## What is in it

- a folder for each project, with one Markdown file for each note, decision, fact and promise, earlier versions too. A note you took back is there as well, marked as undone. A notes app such as Obsidian opens the folder as it is;
- `conversations.md`, with your conversations to read, and a folder with the pictures you added;
- `recordings.md`, with the words of your [recordings](recordings.md) and what came of each;
- `record.json` and `conversations.json` and `recordings.json`, with every field and the words of the files you added, for another program;
- `settings.json`, with the settings you changed. No key is in it.

## What is not in it

- the keys to your AIs and to GitHub;
- the sound of your recordings;
- your calendars and your mail, because AGNTI only reads them. A conversation about a mail or an event can still quote it;
- your standing jobs, what an AI wrote about where each project stands, and changes to your software.

It is for reading, and for taking to another program. To move AGNTI to another computer, use a [backup](backups.md).

Nothing in AGNTI is changed or deleted.

## Or with a command

```
cd ~/agnti
AGNTI_DATA_DIR=~/.agnti-data node apps/server/src/record/export-all-cli.ts --as notes --to ~/my-notes
```

The folder must be new or empty. You get the same files. Without `--as notes` there is one page for each project instead. Confidential notes are left out unless you add `--include-confidential`.

When all of it together is more than 4 GB, the download says so. Use the command then.
