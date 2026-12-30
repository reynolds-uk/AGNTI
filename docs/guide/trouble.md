# When something is wrong

Start with:

```
~/agnti/setup look
```

It says what is running. **System** in the app says the same in more detail, with what to do.

| What you see | What to do |
|---|---|
| The page does not open | Is the computer awake? Run `~/agnti/setup look`, then `~/agnti/setup` |
| AGNTI does not start, and says "not a database" or "malformed" | Run `~/agnti/setup off`, then put your last backup in place: see [When the record is damaged](backups.md#when-the-record-is-damaged) |
| It asks for a code you don't have | `~/agnti/setup code` puts it on the clipboard |
| It opens on the computer and not on the phone | Is Tailscale on, on both? Run `~/agnti/setup phone` again |
| Chat says that an AI can't be reached | Open it under **Your AIs** and press **Try it**. The words there come from the company's own program |
| "A limit has been reached" | Your plan's own limit. Wait, or press the AI's name in Chat and choose another |
| "Could pass your monthly limit" | Raise it on **Work**, or choose a plan or a local AI. See [Your monthly limit](limit.md) |
| An answer knows nothing of your work | Look under your question. "Without your notes" means that the AI [may not read them](privacy.md) |
| A standing job did not run | Open it on **Work**. It says why, and **Run it now** tries again |

`npm run doctor` in the folder checks the settings one by one.

Still stuck? Open an [issue](https://github.com/reynolds-uk/AGNTI/issues). Never paste your sign-in code, a key or your notes there.
