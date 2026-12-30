---
title: Keeping it running
description: Starting the Record after a restart
sidebar:
  order: 9
---

`./setup` does all of this for you, on a Mac and on Linux; see [Get started](/start/install/). This page is for doing it by hand.

On a Mac you can keep the Record running with a launchd user agent. It starts
`npm start` when you sign in and starts it again if it stops. It runs as you,
the user who owns the data folder, and never as root.

## The example file

`deploy/record/agnti-record.plist.example` is the template. Copy it to a
private file, then change every `/Users/example` path to match your machine:
the folder that holds the repository (`/Users/example/agnti`), the data folder
(`/Users/example/agnti-data`), and the two log files in the data folder. The
example keeps the logs in the data folder.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>example.agnti.record</string>
	<key>ProgramArguments</key>
	<array>
		<string>/usr/bin/env</string>
		<string>npm</string>
		<string>start</string>
	</array>
	<key>WorkingDirectory</key>
	<string>/Users/example/agnti</string>
	<key>EnvironmentVariables</key>
	<dict>
		<key>AGNTI_DATA_DIR</key>
		<string>/Users/example/agnti-data</string>
		<key>PATH</key>
		<string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
	</dict>
	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<true/>
	<key>StandardOutPath</key>
	<string>/Users/example/agnti-data/record.out.log</string>
	<key>StandardErrorPath</key>
	<string>/Users/example/agnti-data/record.err.log</string>
</dict>
</plist>
```

`AGNTI_DATA_DIR` must be a folder outside every repository. Create it before
you load the file with `mkdir -p` and `chmod 700` so launchd can write the log
files there and only you can read them. The server also creates the folder at
start if it is missing, with mode 700.

## Load it

Run this as the user who owns the data folder, not with `sudo` and not as
root:

```
launchctl bootstrap gui/$(id -u) <file>
```

For example, after copying the template to
`~/Library/LaunchAgents/example.agnti.record.plist`.

## Check it

```
launchctl print gui/$(id -u)/example.agnti.record
```

This shows whether the job is loaded and running. If it is not, read
`record.err.log` in the data folder.

## What start says

After the address and the sign-in code, the server prints a short block of six
lines saying where things stand:

```
AGNTI is running at http://127.0.0.1:4317
Sign-in code: in <data folder>/sign-in-code.txt
Version: 0.0.0
Record: sound, 0 items
Chat model: not set
Workers: none
Last backup: none yet
Settings: 0 problems
```

The `Version` line shows `AGNTI_RELEASE` when it is set to a value of up to 40
letters, digits, dots, dashes or underscores, otherwise the first line of a file
named `VERSION` beside `package.json` when it holds a name of the same form,
otherwise the version in `package.json`. The other lines say whether the record is sound and how many
current items it holds, whether the chat model is answering, is not reachable
or is not set, how many worker profiles are in `AGNTI_WORKERS` or `none`, the
time of the last backup or `none yet`, and how many settings problems there
are. When settings need a fix the line says `run npm run doctor`. Each summary
check has a two-second limit and never stops the server starting.

To check a setup without starting the server, run
`node apps/server/src/main.ts --check`. It checks the data folder, the port,
the origins and any existing record, prints the same six lines, and exits
without creating the data folder. It exits 0 when AGNTI can start and 1 when it
cannot, with the reason printed first.

Only one AGNTI can run on a data folder. It holds the empty file `running.lock`
there for as long as it runs, and a second one says so and ends without touching
anything. The file can stay when AGNTI is off.

What the log says after the start begins with the day and the time.

## Stop it

```
launchctl bootout gui/$(id -u)/example.agnti.record
```

Replace the label in the check and stop commands if you changed the `Label` in
your copy. This stops the Record until you load the file again or sign in
again.

*Checked against the code on the 27th of December 2026.*
