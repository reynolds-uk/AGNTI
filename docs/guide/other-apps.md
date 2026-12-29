# Let another app read your notes

An AI app that speaks the [Model Context Protocol](https://modelcontextprotocol.io) can read your AGNTI notes. It can search, read a note, and list projects and new notes. It can change nothing.

It is off until you switch it on, at the computer AGNTI runs on:

1. Make a file with one long random line, at least 32 characters, that only you can read (mode 600). Write it with an editor.
2. Add two lines to `~/.agnti-data/settings.env`:

```
AGNTI_MCP=on
AGNTI_MCP_KEY_PATH=/full/path/to/that/file
```

3. Run `~/agnti/setup`.

The address is AGNTI's own address with `/mcp` after it. The app sends the key as a bearer token.

**What is offered.** Work projects only, unless you set `AGNTI_MCP_OFFERS` to `personal` or `all`. Confidential notes, notes taken back and earlier versions are never offered.

**System**, **Other AI apps** shows whether it is on, what is offered, and when it was last read.
