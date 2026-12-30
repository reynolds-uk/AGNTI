# Let another app read your notes

An AI app that speaks the [Model Context Protocol](https://modelcontextprotocol.io) can read your AGNTI notes. It can search, read a note, and list projects and new notes. It can change nothing.

It is off until you switch it on, at the computer AGNTI runs on:

1. In Terminal, make a key: a long random password in a file that only you can read.

```
(umask 077; openssl rand -hex 32 > ~/.agnti-data/apps-key.txt)
```

2. Add two lines to `~/.agnti-data/settings.env`, with the whole path of that file:

```
AGNTI_MCP=on
AGNTI_MCP_KEY_PATH=/Users/you/.agnti-data/apps-key.txt
```

3. Run `~/agnti/setup`.

Give the app the address under **System**, **Other AI apps**, and the key as what most apps call a bearer token.

**What is offered.** Work projects only, unless you set `AGNTI_MCP_OFFERS` to `personal` or `all`. Confidential notes, notes taken back and earlier versions are never offered.

The same page shows whether it is on, what is offered, and when it was last read.
