# Chrome Extension — LeetCode Interview Agent

## 1. Load it (unpacked, for development)

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked**, select the `extension/` folder
4. Note the **extension ID** shown on the card (looks like `abcdefghijklmnopabcdefghijklmnop`)

## 2. Get your OAuth redirect URL

Your redirect URL is:
```
https://<extension-id>.chromiumapp.org/
```
Use this as the **Authorization callback URL** when creating the GitHub OAuth
App at https://github.com/settings/developers (see backend/README.md step 2).

> Note: every time you reload an *unpacked* extension without a fixed `key` in
> the manifest, Chrome may keep the same ID as long as the folder path doesn't
> change — but if you ever see auth break after reloading, re-check the ID in
> `chrome://extensions` and update your GitHub OAuth App's callback URL to match.

## 3. Point it at your backend

Click the extension icon → ⚙ (settings) → set **Backend URL** to wherever
your FastAPI server is running (default `http://localhost:8000`). If you
deploy the backend elsewhere, also add that URL to `host_permissions` in
`manifest.json` and reload the extension.

## 4. (Optional) Turn on full auto mode

By default, an Accepted submission only auto-*captures* — you still open the
popup and click Generate/Upload yourself. To make it fully hands-off:

1. Click the extension icon → **Connect GitHub**
2. Click ⚙ settings → check **"Auto-generate & upload as soon as a
   submission is Accepted"**
3. Pick a **Default repo for auto-upload** from the dropdown → **Save settings**

From now on: solve on LeetCode → hit Submit → get Accepted → the extension
(via its background service worker) automatically calls `/solve` then
`/github/upload` to your default repo, with **zero clicks**. You'll get a
Chrome notification with a link summary when it's done (or an error
notification if something failed — your capture stays saved so you can finish
manually from the popup if that happens).

## 5. Use it manually (auto mode off, or one-off override)

1. Open any `leetcode.com/problems/<slug>` page, write your solution, and hit
   **Submit** on LeetCode itself
2. Once LeetCode shows **"Accepted"**, the extension auto-detects it and
   captures the problem + your code in the background — the toolbar icon
   gets a green **"1"** badge
3. Click the extension icon → fields are already pre-filled — review/fix the
   title, language, or code if scraping missed anything (LeetCode's DOM
   classes are obfuscated and change often, so this is a manual safety net)
4. (First time only) click **Connect GitHub**
5. Click **2. Generate optimized solution + interview guide** (10-30s, calls Groq)
6. Pick a repo from the dropdown, adjust the folder path if you want
7. Click **3. Upload to GitHub** — commits `original.<ext>`, `optimized.<ext>`,
   and `INTERVIEW_GUIDE.md` under `<repo>/<folder>/`

You can also skip waiting for auto-detect and click **"1. Capture problem from
this tab"** manually at any time (e.g. to re-run on code that's already accepted).

### How auto-detection / auto-pipeline works

`content.js` runs a `MutationObserver` on the page and watches for LeetCode's
submission-result element to show the text **"Accepted"** (debounced so it
doesn't fire repeatedly off the same DOM update). On a hit, it scrapes the
problem + code, saves it to `chrome.storage.local` under `pendingCapture`,
and messages `background.js` with the data.

`background.js` (a service worker, runs even with the popup closed) checks
your saved settings:
- **Auto mode off** → just badges the toolbar icon ("1") for manual follow-up.
- **Auto mode on** → calls your backend's `/solve` then `/github/upload`
  directly, using your saved JWT and default repo, and shows a Chrome
  notification with the result. No popup needs to be open for this to run.

## How the pieces work

- **content.js** runs only on LeetCode problem pages. It reads the problem
  text/title/tags from the DOM, and reconstructs your code by reading Monaco
  editor's virtualized `.view-line` elements sorted by their `top` offset
  (Monaco only renders visible lines as absolutely-positioned divs).
- **popup.js** owns all the orchestration: settings, GitHub OAuth via
  `chrome.identity.launchWebAuthFlow`, calling the backend's `/solve` and
  `/github/*` endpoints, and rendering results.
- No background service worker is needed — everything the extension does
  happens either in the content script (DOM reading) or the popup (network
  calls + OAuth), which keeps the permission footprint small
  (`storage`, `identity`, and host permissions for leetcode.com + your backend).

## If scraping breaks after a LeetCode redesign

Edit the selector lists at the top of `content.js` (`getTitle`, `getDifficulty`,
`getTags`, `getDescription`) — each already has 2-3 fallback selectors, just
add a new one matching the current DOM. The code field always has a manual
textarea fallback in the popup regardless.
