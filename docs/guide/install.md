# Install

You need:

- a Mac or a Linux computer that stays on;
- [Node](https://nodejs.org/en/download) 22.18 or newer, which runs AGNTI. On a Mac, choose the macOS Installer (.pkg) on that page, open it, and follow it to the end;
- git, which fetches AGNTI. A Mac offers to install it when you need it.

`setup` is new. If it stops, [say where](https://github.com/reynolds-uk/AGNTI/issues), and leave out anything that is yours.

Open Terminal (on a Mac, it is in Applications, Utilities) and run these two lines:

```
git clone https://github.com/reynolds-uk/AGNTI ~/agnti
~/agnti/setup
```

On a Mac:

- The first time you paste into Terminal, macOS may warn you. Read the two lines, and allow it if you want to go on.
- Without git, a window offers to install the command line developer tools. Both lines then stop with an error. Press **Install**, wait until it has finished, and run both lines again.
- If git says that `agnti` "already exists and is not an empty directory", you have a folder of that name. To a Mac, `AGNTI` and `agnti` are one name. Use another in both lines, such as `~/agnti-app`, and wherever this guide says `~/agnti`.
- macOS may say that `run.sh` can run in the background. That is AGNTI. Leave it on under **System Settings**, **General**, **Login Items & Extensions**, or AGNTI does not start again after a restart.

Keep the folder out of Documents, Desktop and Downloads. macOS stops background programs from running there.

A Mac that nobody uses goes to sleep, and AGNTI with it. See [how to keep it awake](where-it-runs.md#keep-a-mac-awake).

## What the second line does

It takes a few minutes the first time and never asks for your password.

1. It builds the app from the code you fetched.
2. It makes a private folder for your notes, `~/.agnti-data`.
3. It starts AGNTI, and has it start again whenever you sign in to the computer. On a Linux server it also asks for it to go on after you sign out, and tells you if you have to say so yourself. Where Linux has no systemd, AGNTI runs in that Terminal instead, for as long as it is open: `~/agnti/setup code` in another one gives the sign-in code.
4. On a Mac, it starts the part that can use an AI plan you already pay for.
5. It opens AGNTI in your browser and puts your sign-in code on the clipboard, or says which file it is in.

If something is in the way, it stops and says what to do. You can run it again safely.

## Sign in

Paste the code into the sign-in page. Anyone who has the code can open your notes, so paste it nowhere else. To get it again, run `~/agnti/setup code`.

After that you can sign in with Touch ID, Face ID or another passkey: AGNTI offers it once you are in. It works at the address `setup` gives you, with `localhost` in it, and not at one made of numbers.

## Look first, with made-up notes

```
cd ~/agnti
npm ci
npm run build:web
node tools/try-it.mjs
```

The last line gives an address and a sign-in code for a copy with a made-up owner and made-up projects. Ctrl+C ends it, and nothing is kept.

Next: [Your first day](first-day.md).
