# Changelog

## 3.0.1

* ☕ Support link to Ko-fi in the panel and in the Done message.

## 3.0.0

Rewritten from scratch.

* Removes through Steam's `removelicense` endpoint instead of clicking Remove and waiting for a page reload.
* Scans every page of the license list, and re-reads them at the end to catch leftovers.
* Category chips with multilingual patterns, protect list, filters by name, ID, acquisition method and date.
* "Likely error 29" tag learned from your own history.
* Error 29 skips an item for good, error 24 stops and asks you to sign in again.
* Unknown errors move the item to the end of the queue, 3 failures skip it.
* New Custom mode. Error 84 wait is configurable (6 h by default).
* State lives in `localStorage`: survives reloads and browser restarts, one running tab at a time with takeover.
* Lists for Queue, Protected, Removed, Skipped and Locked, with paging. CSV export.
* Draggable, collapsible panel, ETA with finish time, desktop notifications, screen wake lock.

## 2.5.0

* Ultra Safe is the default mode. Hover effects on buttons.

## 2.4.0

* Ultra Safe: 3 min between removals, burst of 10, cooldown 10 to 15 min.

## 2.3.0

* Burst cooldown.

## 2.2.0

* Counter saved before Steam reloads the page.

## 2.1.0

* Error 84 dialog is dismissed automatically. First removal starts right away.

## 2.0.0

* Ultra Safe mode, Play, Pause and Stop, 6 hour wait after error 84.

## 1.x

* First versions: automatic clicking of Remove, Aggressive and Safe modes.
