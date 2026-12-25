<p align="center"><img src="assets/icon.svg" width="96" alt=""></p>
<h1 align="center">ViewKeeper</h1>
<p align="center">Puts the view count back on every post in your X timeline.</p>

![An X timeline with the view count on every post, and the details shown on hover](docs/timeline.png)

https://github.com/user-attachments/assets/74bb4c0f-81a2-404b-99ed-9bb8c33b7c07

## Install

ViewKeeper isn't in the Chrome Web Store, so you add it by hand. It takes a couple of minutes and you only do it once.
It works in the browser on your computer, not in the X phone app.

| Your browser | What to install |
| --- | --- |
| Chrome, Edge, Brave, Arc or Opera, version 121 or later | [The extension](#the-extension) (recommended) |
| Firefox, or if you already use Tampermonkey or Violentmonkey | [The userscript](#the-userscript): the same views, without the popup |

### The extension

**1. Download it.** Open the [latest release](../../releases/latest). Under *Assets*, click the file called
`viewkeeper-` and a version number, ending in `.zip`. You don't need the ones called *Source code*.

**2. Unzip it.** On Windows, right-click the file and choose *Extract All*. On a Mac, double-click it.
Then move the unzipped folder somewhere it can stay, such as Documents.

> The browser reads ViewKeeper from that folder every time it starts. If you delete or move the folder, it stops working.

**3. Open the extensions page.** Copy this into the address bar and press Enter. It works in all five browsers:

```
chrome://extensions
```

**4. Turn on Developer mode** (1 in the picture). The switch is at the top right; in Edge, it's in the menu on the left.
Leave it on: Chrome 134 and later turn off extensions added by hand when it's off.

**5. Click Load unpacked** (2 in the picture) and choose the folder you unzipped. If there is another folder with the same
name inside it, choose the inner one: the right folder is the one that has `manifest.json` in it.

![The extensions page, with the Developer mode switch marked 1 and the Load unpacked button marked 2](docs/install-load.png)

ViewKeeper now appears in the list:

<img src="docs/install-done.png" width="432" alt="The ViewKeeper card in the extensions page, with its reload button circled">

**6. Reload X.** Press F5 (⌘R on a Mac) in every X tab you already had open. That's it: each post shows its views next to
the likes.

**7. Pin the icon** (optional). Click the puzzle piece next to the address bar, then the pin next to ViewKeeper. Click the
icon to change the color, the style, the position and the extras.

### The userscript

1. Install [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/) in your browser.
2. Only for Tampermonkey in Chrome, Edge and similar browsers: open `chrome://extensions`, click *Details* on Tampermonkey
   and turn on **Allow User Scripts**. Before version 138, turn on Developer mode instead
   ([Tampermonkey's help](https://www.tampermonkey.net/faq.php?q=Q209)).
3. [Open the ViewKeeper userscript](../../raw/main/userscript/viewkeeper.user.js) and click **Install**.
4. Reload X.

It has no popup: to change how it looks, edit `DEFAULTS` at the top of the script. Use the extension or the userscript, not both.

### Update

- **Extension:** download the new ZIP from the [latest release](../../releases/latest) and replace the files in the same
  folder. Then open `chrome://extensions`, click the reload button on the ViewKeeper card (circled in the picture above)
  and reload X. If you keep the same folder, you keep your settings.
- **Userscript:** Tampermonkey and Violentmonkey look for new versions by themselves.

### Uninstall

Open `chrome://extensions`, click **Remove** on the ViewKeeper card and delete the folder. For the userscript, delete it
from the Tampermonkey or Violentmonkey dashboard.

### If something doesn't work

| What you see | What to do |
| --- | --- |
| *Manifest file is missing or unreadable* | You chose the wrong folder. Choose the one that has `manifest.json` in it. |
| No views on the posts | Reload the X tab. Then open the popup and check that the switch at the top is on. |
| `OFF` on the icon | Views are switched off. Turn them on in the popup or press Alt+Shift+V. |
| `!` on the icon | X has changed something. Look for an [update](../../releases/latest). |
| ViewKeeper is gone or turned off | Check that Developer mode is on and that the folder is still where it was. If you moved it, repeat step 5. |
| Something else | Open the popup, press *More* → *Copy report* and paste it in an [issue](../../issues). |

> This is an early version, tried on the live X site. X changes often, so something may stop working until there is an update.

## What you get

- **Views** on every post, in X's own style, in light and dark.
- **Your look:** color, style, position and extras, in four clicks.
- **Details on hover:** exact number, reactions, views per hour and more.
- **Radar:** the posts growing fastest, and what works for each profile.

![The popup, with its four controls, next to a timeline with pink view counts](docs/popup.png)

Every option is explained in the [guide](docs/GUIDE.md), along with how to build and test it.

## Privacy

- **No tracking.** Nothing about you is collected or sent.
- **No extra requests.** It only reads what X already sends to your browser.
- **Only on X.** Your settings stay on your device.

More in [PRIVACY.md](PRIVACY.md).

## Credits

Based on [Tweet Views Back](https://github.com/markyy8/tweet-views-back) by markyy8. [MIT license](LICENSE).
Not affiliated with or endorsed by X Corp.
