# Security

## What protects your notes

| | |
|---|---|
| **Where they are** | In one file on your computer, that only the user AGNTI runs as can read |
| **Who can open the app** | Someone with your sign-in code, or your face or finger on a device you signed in |
| **From outside** | AGNTI listens on the computer itself. Your phone comes in over your private network |
| **An AI's answer** | Is only ever shown as text. It can't press a button or change a note |
| **Company programs** | Answer in an empty folder with their own tools switched off, and are stopped if they use one. On a Mac they are also behind the system's sandbox, which keeps them out of your notes |
| **Software they build** | Is made on a copy, checked with no network, and shown to you line by line. Only you can put it in |
| **[Notices](phone.md#notices)** | Are encrypted for the one device they go to, and stop when it is signed out |
| **Keys, app passwords, where your devices get notices, and the private addresses of your calendars** | Each in a file only you can read. Never shown, logged or backed up |

## What does not

- **AGNTI does not encrypt your notes.** Turn on your computer's own disk encryption: FileVault on a Mac.
- **Someone signed in to your computer as you** can read everything you can.
- **What you send to a company's AI** is out of your hands.
- **Text an AI reads can try to steer it.** It can make an answer wrong. It can't make AGNTI do something.

## Report a problem

Please don't open a public issue. On GitHub, open the **Security** tab and choose **Report a vulnerability**. The [security policy](../SECURITY.md) has the details, and the known weak points.
