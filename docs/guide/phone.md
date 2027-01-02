# On your phone

Your phone reaches AGNTI over your own private network. AGNTI is never put on the open internet.

```
~/agnti/setup phone
```

This uses [Tailscale](https://tailscale.com), a private network that is free for one person. If it is missing, the command says where to get it. Install Tailscale on the phone too, and sign in to the same account. If the command says that names or certificates are off, turn on MagicDNS and HTTPS certificates on [Tailscale's DNS page](https://login.tailscale.com/admin/dns), and run it again.

1. Open the address the command prints, on your phone.
2. Sign in. For a short code, open **Account** on a device that is signed in, then **This device and sign out**, then **Sign in another device**. On a phone, that is the round button at the top right.
3. Turn on Face ID when AGNTI offers it.
4. Add the page to your home screen, with the browser's Share button. Newer iPhones keep it under the three dots. It then opens like an app. On an iPhone, sign in there once more: it is kept apart from Safari.

When your phone can't reach AGNTI, it shows a page that says what to look at: mostly, Tailscale is off on the phone, or the computer at home is asleep.

Use the same address on the computer from now on. If you had set up Touch ID there, set it up again.

To undo it, run `~/agnti/setup phone off`.

## Keep something from another app

Whatever stands at the end of this address is put in a new note, for you to look at and keep. Nothing is kept until you press **Keep**. The words stand in the address, so your browser's history may hold them.

```
https://your-address/share?text=
```

On an iPhone, a shortcut puts it in every Share menu. In Apple's **Shortcuts** app:

1. Press **+**, add the action **URL Encode**, and give it **Shortcut Input**.
2. Add the action **Open URLs**. Write the address above in it, with your own in front, and put **URL Encoded Text** right after it.
3. Under the shortcut's details, turn on **Show in Share Sheet**, and call it "Keep in AGNTI".

Then select words, or open a page, and press **Share**, **Keep in AGNTI**. It opens in Safari, so sign in there once too. A link is always short enough; a very long text is not, and is better [brought in as a file](bring-in.md).

## Lost a device?

On another device, open **This device and sign out** and press **Sign out the other devices**. That also takes the key away from [other AI apps](other-apps.md), in case somebody made one on the lost device. Then press **Remove** beside the lost one, so that its Face ID does not sign it in again. What it showed last stays on it until it next reaches AGNTI, so lock or erase it with its maker's service too.

## Notices

AGNTI can tell you when a job is done or did not work, when something waits for your yes, and in the morning when there is something in your brief. A notice only says that there is something to see. It never says what.

1. On the phone, open AGNTI. On an iPhone, open it from the Home Screen: Safari itself can't show notices from a page.
2. Open **System**, then **Settings**, and press **Turn on notices**. Allow them when the phone asks.
3. Press **Send a test notice**.

Press a notice, and the page it speaks of opens. Each device is turned on by itself, up to ten of them, and a computer can be one too. An iPhone needs iOS 16.4 or newer.

What you are told of, and quiet at night, are chosen in the same place.

- **To stop them,** press **Turn off** in the same place. A device that is signed out, by itself or from another one, gets no more.
- **If you refused them,** the phone does not ask again. On an iPhone, open its **Settings**, then **Notifications**, then **AGNTI**, and allow them.
- **None comes?** The computer at home has to be awake and on the internet. A phone that is switched off gets a notice when it is on again, up to twelve hours later.

The notice goes over the internet, by the service of the maker of your phone or browser. [What that service learns](privacy.md#what-agnti-itself-sends).

### Through another app

If you use an app that gives you a private web address and shows what is sent there, AGNTI can send its notices to that too. The address is the site and one word of 8 letters or more. Add a line with it to `~/.agnti-data/settings.env`, such as `AGNTI_PUSH_URL=https://notices.example/a-long-secret-word`, and run `~/agnti/setup`. With both set up, both are sent to.
