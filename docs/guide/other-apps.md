# Let another app read your notes

An AI app that speaks the [Model Context Protocol](https://modelcontextprotocol.io) can read your AGNTI notes. It can search, read a note, and list projects and new notes. It can change nothing.

It is off until you turn it on:

1. Open **System**, then **Your notes**. Under **Let another AI app read them**, press **Turn it on**.
2. Press **Copy for the app**, and paste it in that app's settings for MCP servers. An app that asks for the parts one by one takes the address, and the key as a bearer token.

**The key is shown once.** AGNTI keeps only a mark by which it knows the key again. If you lose it, press **Make a new key**. Every app that used the old one then needs the new one.

**What it may read** is work projects only, until you choose personal ones or all of them. Confidential notes, notes you took back and earlier versions are never offered.

The same place shows how often your notes were read today, and when last. **Turn it off** ends it for every app at once, and so does [**Sign out the other devices**](phone.md#lost-a-device).

## From the settings file

On a computer without a screen you can set it there instead. What the file says counts, and the app then shows it without changing it. Put a long random password in a file that only you can read, name it with its whole path, and run `~/agnti/setup`:

```
AGNTI_MCP=on
AGNTI_MCP_KEY_PATH=/Users/you/.agnti-data/apps-key.txt
AGNTI_MCP_OFFERS=work
```
