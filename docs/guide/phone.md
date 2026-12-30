# On your phone

Your phone reaches AGNTI over your own private network. AGNTI is never put on the open internet.

```
~/agnti/setup phone
```

This uses [Tailscale](https://tailscale.com), a private network that is free for one person. If it is missing, the command says where to get it. Install Tailscale on the phone too, and sign in to the same account. If the command says that names or certificates are off, turn on MagicDNS and HTTPS certificates on [Tailscale's DNS page](https://login.tailscale.com/admin/dns), and run it again.

1. Open the address the command prints, on your phone.
2. Sign in. For a short code, open **Account** on a device that is signed in, then **This device and sign out**, then **Sign in another device**. On a phone, that is the round button at the top right.
3. Turn on Face ID when AGNTI offers it.
4. Add the page to your home screen, with the browser's Share button. It then opens like an app.

Use the same address on the computer from now on. If you had set up Touch ID there, set it up again.

To undo it, run `~/agnti/setup phone off`.

## Lost a device?

On another device, open **This device and sign out** and press **Sign out the other devices**. Then press **Remove** beside the lost one, so that its Face ID does not sign it in again. What it showed last stays on it until it next reaches AGNTI, so lock or erase it with its maker's service too.

## Notices

AGNTI can send a notice to your phone when a job is done or did not work, or something waits for your yes. A notice only ever says that there is something to see. It never says what.

This needs another app on your phone: one that gives you a private web address and shows what is sent there. The address is the site and one word of 8 letters or more. Add a line with it to `~/.agnti-data/settings.env`, such as `AGNTI_PUSH_URL=https://notices.example/a-long-secret-word`, and run `~/agnti/setup`. Which notices you get, and quiet hours, are under **System**, **Settings**.
