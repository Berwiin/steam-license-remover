# 🗑️ Steam License Bulk Remover

A Tampermonkey userscript that removes free licenses from your Steam account in bulk. It talks to Steam's own removal endpoint, reads every page of your license list, lets you choose exactly what goes, and paces itself so Steam's rate limit does not stop it for good.

![Tampermonkey](https://img.shields.io/badge/Tampermonkey-compatible-brightgreen?logo=tampermonkey)
![License](https://img.shields.io/github/license/Berwiin/steam-license-remover)
![Version](https://img.shields.io/badge/version-3.0.1-blue)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-support%20the%20project-ffb21e?logo=kofi&logoColor=white)](https://ko-fi.com/martinfilip)

<p align="center"><img src="docs/preview.png" alt="License Remover panel on the Steam licenses page" width="434"></p>

<p align="center"><b><a href="https://github.com/Berwiin/steam-license-remover/raw/main/steam-license-remover.user.js">Install</a> &nbsp;|&nbsp; <a href="CHANGELOG.md">Changelog</a> &nbsp;|&nbsp; <a href="https://github.com/Berwiin/steam-license-remover/issues/new/choose">Report a bug</a> &nbsp;|&nbsp; <a href="https://ko-fi.com/martinfilip">Support</a></b></p>

## Why?

Bundles, giveaways and free promotions fill a Steam account with thousands of soundtracks, demos and DLC you never wanted. Steam has no bulk option, every license needs its own confirmation. This script does it for you.

## Features

**Removal**
* Uses Steam's own `removelicense` endpoint, the same one the Remove button calls. No clicking, no page reloads.
* Scans every page of your license list (Steam splits it into pages), so nothing is missed.
* Re-reads all pages at the end of a run to catch leftovers.

**Control over what goes**
* Category chips: Soundtracks, Demos & trailers, DLC & extras, Tools & servers, Games & other. Turn a chip off to keep that kind of item. Patterns work in English, Chinese, Japanese, Korean, Russian, Spanish, French and Italian.
* An item with several tags is kept if any of its tags is off. Keeping always wins.
* Protect list: never remove a license you want to keep. Protect one item, or everything that matches your filters at once.
* Filters on every list: search by name or package ID, acquisition method, acquired date range.
* "⚠ Likely error 29" tag for items Steam will probably refuse (Free Weekend items, plus acquisition methods that returned error 29 before on your account). Turn it off to save requests.

**Rate limits**
* Four speed modes, Ultra Safe by default.
* Burst cooldown: after a set number of removals the script takes a break on its own.
* Error 84 (rate limited): waits 6 hours (you can change it), then continues by itself. The countdown survives reloads and browser restarts.
* Unknown errors: the item goes to the end of the queue, after 3 failures it is skipped. 4 failures in a row trigger a 15 minute cooldown.

**Comfort**
* ▶ Play, ⏸ Pause, ⏹ Stop. Pausing during a cooldown keeps the countdown, Play continues it.
* A fresh start removes the first item right away, the pause applies after it.
* Survives reloads and closing the tab. Open the page again and it continues where it left off.
* Only one tab runs at a time. A second tab shows the status, and takes over if the first one is closed.
* Live stats, progress bar, ETA with finish time, progress in the tab title.
* Removed, Skipped and Locked lists with paging. Export of removed licenses to CSV.
* Optional desktop notification when done or rate limited. Keeps the screen awake while running.
* Draggable and collapsible panel in Steam colors. Double click the header to put it back in the corner.

## Installation

1. Install [Tampermonkey](https://www.tampermonkey.net/) (Chrome, Edge, Firefox).
2. Click **[Install script](https://github.com/Berwiin/steam-license-remover/raw/main/steam-license-remover.user.js)** and confirm in Tampermonkey.

If you used v2, this replaces it (same name). Do not keep both enabled.

## Usage

1. Open **[store.steampowered.com/account/licenses](https://store.steampowered.com/account/licenses/)** while signed in.
2. Press **🔍 Scan**. It reads every page and removes nothing.
3. Look through the **Queue** tab. Turn off categories you want to keep, protect single items with 🛡.
4. Pick a mode and press **▶**. Confirm the count.
5. Leave the tab open. It keeps running in a background tab, the timing just gets a little less precise.

## Speed modes

| Mode | Delay between removals | Burst | Cooldown after a burst |
|------|------------------------|-------|------------------------|
| ⚡ Aggressive | 5 s + up to 1 s | 8 | 1.5 min |
| 🛡️ Safe | 15 s + up to 3 s | 8 | 1 to 2 min |
| 🐢 **Ultra Safe** (default) | 3 min + up to 30 s | 10 | 10 to 15 min |
| ⚙ Custom | your values | your values | your values |

Valve does not publish the limits for license removal. The values come from testing and from what others report. Ultra Safe is slow on purpose: it is the mode least likely to trigger error 84.

## Steam error codes

| Code | Meaning | What the script does |
|------|---------|----------------------|
| 84 | Rate limited | Waits 6 h (configurable), then continues by itself |
| 29 | Steam refuses to remove this item | Skips it for good, learns which acquisition methods tend to fail |
| 24 | Session expired | Stops. Sign in again and press ▶ |
| other | Unknown error | Moves the item to the end, skips it after 3 failures |

## Settings (⚙ Settings in the panel)

* Delay, jitter, burst size, cooldown range (Custom mode)
* Error 84 wait in hours (all modes)
* Re-scan at the end to catch leftovers
* Keep the screen awake
* Desktop notifications

## Notes

* Removing cannot be undone. Most free items can be added again from the store, but delisted or region locked ones are gone for good.
* Licenses without a Remove button (purchases, gifts, time limited licenses) are never touched. They are listed in the **Locked** tab.
* Data is stored in your browser only (`localStorage` on store.steampowered.com).
* The rate limit is tied to your account and IP. Other Steam tools running at the same time can trigger it sooner.

## Troubleshooting

* **The panel does not show up.** Check that the script is enabled in Tampermonkey and that you are on `store.steampowered.com/account/licenses`. In Chrome, Tampermonkey needs "Allow user scripts" turned on in the extension details.
* **Error 84 right after starting.** Steam is still blocking you from an earlier run. Let the wait run out, or switch to 🐢 Ultra Safe.
* **"No Steam session found" or error 24.** Sign in on the store page again, reload it and press ▶.
* **The queue is empty after a scan.** Check the category chips and the Protected tab.
* **Start over completely.** Stop the script, then run this in the browser console on the licenses page and reload:
  ```js
  Object.keys(localStorage).filter(k => k.startsWith('slr3_')).forEach(k => localStorage.removeItem(k));
  ```

## Reporting a bug

Open an [issue](https://github.com/Berwiin/steam-license-remover/issues/new/choose) with the script version, browser, mode and the last lines of the Log tab.

## Support the project

<p align="center"><a href="https://ko-fi.com/martinfilip"><img src="docs/img/kofi.svg" width="760" alt="This project runs on coffee. Support it on Ko-fi, ko-fi.com/martinfilip"></a></p>

Click the banner or scan the code with your phone. The same link is in the panel under ☕ Support.

<p align="center"><a href="https://github.com/Berwiin/steam-license-remover/stargazers"><img src="https://img.shields.io/github/stars/Berwiin/steam-license-remover?style=for-the-badge&logo=github&label=Star&color=ffb21e&labelColor=161b26" alt="Star on GitHub"></a></p>

<p align="center"><b>⭐ A star on GitHub helps too.</b></p>

## Credits

Ideas and the multilingual category patterns are adapted from [Steam Free License Cleaner](https://github.com/LunaLi-hub/Steam-Free-License-Cleaner-Bulk-Remove-Free-Steam-Licenses) by luna (MIT).

## License

MIT, see [LICENSE](LICENSE).
