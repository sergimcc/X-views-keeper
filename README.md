<p align="center"><img src="assets/icon.svg" width="96" alt=""></p>
<h1 align="center">ViewKeeper</h1>
<p align="center">Puts the view count back on every post in your X timeline.</p>

![An X timeline with the view count on every post, and the details shown on hover](docs/timeline.png)

https://github.com/user-attachments/assets/74bb4c0f-81a2-404b-99ed-9bb8c33b7c07

## Install

**Chrome, Edge, Brave, Arc or Opera** (version 121 or later)

1. [Download the ZIP](../../archive/refs/heads/main.zip) and unzip it somewhere you won't delete.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.
4. Reload X.

**Tampermonkey or Violentmonkey:** [install the userscript](../../raw/main/userscript/viewkeeper.user.js). It has no popup.

> Early version, tried on the live X site. X changes often: if something fails, open the popup, press *More* → *Copy report*
> and paste it in an [issue](../../issues).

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
