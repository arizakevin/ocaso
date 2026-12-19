# How Ocaso works

## Why it exists

Dark Reader's popup shows nothing until its background script answers, and a site switch goes through that script too. Safari suspends background scripts, so the popup sometimes took seconds or stayed blank. In Ocaso:

- The popup and the settings page read and write `storage.local` themselves.
- Every page's content script reads the same storage at page start, decides on its own whether to darken, and listens for changes. A switch in the popup reaches open pages directly.
- The background script only looks up site-specific fixes, fetches stylesheets a page may not read itself, and handles the two shortcuts. If it is slow or asleep, pages are still dark, with the generic fix, and the site's fix is applied when the answer comes.

## What it has

- On/off, and "Darken this site" per site.
- Brightness, contrast, sepia, grayscale.
- "Only when macOS is in Dark Mode".
- Sites that are dark already are left alone (Dark Reader's list and its page check), with "Darken anyway" in the popup.
- Settings page: both site lists, import of a Dark Reader settings export, export.

Not included: Dark Reader's filter and static modes, per-site themes, fonts, schedules, its developer tools and news.

## Layout

| Path | What |
|---|---|
| `upstream/` | Dark Reader, a git submodule. Not modified. |
| `src/shared/settings.ts` | The settings, the on/off decision for a page (`pageState`), list helpers, the import. |
| `src/content/index.ts` | Content script: reads settings, runs the engine, reacts to changes. |
| `src/content/proxy.ts` | Page-world helper for pages that block inline scripts (see below). |
| `src/background/index.ts` | Site fixes lookup, fetches, shortcuts. |
| `src/popup/`, `src/options/`, `src/ui.css` | The popup and the settings page. Plain HTML, system font and colours. |
| `tools/bundle.mjs` | Builds `dist/` with Dark Reader's own rollup and TypeScript (`node_modules` is a link to `upstream/node_modules`). |
| `tools/make-icons.py` | Draws the icons into `src/icons/` and the app's icon set. |
| `xcode/Ocaso` | The Safari app, made by `xcrun safari-web-extension-converter`. It references the files in `dist/`. |

The engine is built with all of Dark Reader's platform switches off, so it detects Safari and takes its Safari code paths.

## Tests

```bash
./build.sh test
```

Unit tests cover the settings logic. To try the built extension in an ordinary browser tab, with a stand-in for Safari's extension APIs:

```bash
node test/serve.mjs
```

Then open `http://127.0.0.1:4179/test/harness/page.html` (a light page that gets darkened), `/ext/popup/index.html?tab=https://www.example.com/` (the popup) or `/ext/options/index.html`. In the harness the "already dark" check is off, because there the content script shares the page's JavaScript world; `test/harness/stub.js` says why.

## Notes

- **Signing.** `build.sh` signs with an Apple Development certificate for use on the building Mac; `release.sh` signs with Developer ID and notarizes. Either way Safari accepts it without "Allow Unsigned Extensions". To build with your own certificate, change `TEAM` in `build.sh`. Bundle ids: `com.chelonelabs.ocaso` and `com.chelonelabs.ocaso.Extension`.
- **Regenerating the Xcode project.** The converter gives the app a bundle id that doesn't match its extension. After regenerating, set the app's `PRODUCT_BUNDLE_IDENTIFIER` back to `com.chelonelabs.ocaso` in `project.xcproj`. The project lists the top-level items of `dist/` one by one, so a new top-level file in `dist/` has to be added there too.
- **Page-world script.** To see styles that page JavaScript adds, the engine injects an inline script into the page. Pages whose security policy blocks inline scripts need `proxy.js` to run in the page's world (`"world": "MAIN"`), which the converter says Safari ignores. If Safari does ignore it, such pages can stay partly light. `proxy.js` does nothing when it finds itself in the extension's world.
- **Name and icon** are Ocaso's own. Dark Reader's name and logo are not used.
