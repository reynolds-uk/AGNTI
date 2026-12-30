# On your phone

Your phone reaches AGNTI over your own private network. AGNTI is never put on the open internet.

```
~/agnti/setup phone
```

This uses [Tailscale](https://tailscale.com), a private network that is free for one person. If it is missing, the command says where to get it. Install Tailscale on the phone too, and sign in to the same account.

1. Open the address the command prints, on your phone.
2. Sign in. On a device that is already signed in, open the account menu for a short code to sign in the new one.
3. Turn on Face ID when AGNTI offers it.
4. Add the page to your home screen. It then opens like an app.

To undo it, run `~/agnti/setup phone off`.

## Lost a device?

Open the account menu on another device and sign the others out. Then press **Remove** beside the lost one, so that its Face ID does not sign it in again.

## Notices

AGNTI can send a notice to your phone when a job is done or something waits for your yes. A notice only ever says that there is something to see. It never says what.

Notices need a service with an app for your phone that shows what is sent to a private address, by an `https` post. Add a line with that address to `~/.agnti-data/settings.env`, such as `AGNTI_PUSH_URL=https://notices.example/a-long-secret-word`, and run `~/agnti/setup`. Which notices you get, and quiet hours, are under **System**, **Settings**.
