# When something is wrong

Start with:

```
~/agnti/setup look
```

It says what is running. **System** in the app says what needs a look, and each line leads to where you put it right.

| What you see | What to do |
|---|---|
| The page does not open | Is the computer awake, and are you signed in on it? Run `~/agnti/setup look`, then `~/agnti/setup` |
| It is gone after a restart of the Mac | Sign in on the Mac. If it still does not open, see that `run.sh` is on under **System Settings**, **General**, **Login Items & Extensions** |
| `git` says that the folder "already exists and is not an empty directory" | There is a folder `agnti` in your home folder already, in capitals or not. Use another name in both lines, such as `~/agnti-app` |
| `git` says "invalid active developer path" | An update of macOS took git out. Run `xcode-select --install`, and wait until it has finished |
| AGNTI does not start, and says "not a database" or "malformed" | Run `~/agnti/setup off`, then put your last backup in place: see [Restore](backups.md#restore) |
| AGNTI does not start, and says "running already on this data folder" | It is on. Open it, or run `~/agnti/setup off` before you start it another way |
| "has no room left" | The disk of the computer is full. Make room and try again. What was there before is still there |
| "Your record is busy" | Another program holds your notes for a moment. If it goes on, end that program |
| It asks for a code you don't have | `~/agnti/setup code` puts it on the clipboard, or says which file it is in |
| It opens on the computer and not on the phone | Is Tailscale on, on both? Run `~/agnti/setup phone` again |
| Chat says that an AI can't be reached | Open it under **Your AIs** and press **Try it**. The words there come from the company's own program |
| "tried to do something on the computer" | A company's program reached for a tool while it should only answer, and AGNTI stopped it. The message names the tool. Ask again, and if it goes on, [open an issue](https://github.com/reynolds-uk/AGNTI/issues) with that name |
| "limit is reached", or "says a limit has been reached" | Your plan's own limit. The button under it asks another AI the same question. Or wait: AGNTI says when it opens, if the company told it |
| "could pass your monthly limit" | Raise it under **Your AIs**, or choose a plan or a local AI. See [Your monthly limit](limit.md) |
| An answer knows nothing of your work | Look under your question. "Without your notes" means that the AI [may not read them](privacy.md) |
| No notices come | Press **Send a test notice** under **System**, **Settings**, on the phone. See [Notices](phone.md#notices) |
| A standing job did not run | Open it on **Work**. It says why, and **Run now** tries again |
| Nothing starts | See if Work says "Everything is paused", and press **Carry on** |

`cd ~/agnti` and then `npm run doctor` checks the settings one by one.

Still stuck? Open an [issue](https://github.com/reynolds-uk/AGNTI/issues). Never paste your sign-in code, a key or your notes there.

## A list can't be read

When the app says that the list of your AIs, calendars or mailboxes can't be read, a file in AGNTI's data folder is damaged, or others can open it. Move the folder `ais`, `calendars` or `mail` out of `~/.agnti-data`, run `~/agnti/setup`, and add them again. With `ais`, set your monthly limit again too.
