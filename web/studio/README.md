# LOOM-8 Web Studio

GitHub Pages serves docs/app on the ios branch. Run the following from the repository root with Python 3 and a current Node.js.

- Edit docs/app/studio.js, engine.js, style.css or index.html. The sample catalog and WAVs mirror iOS/Crates.bundle. The browser libraries include the LOOM-8 sample bank codec and port discovery under MPL 2.0.
- Increment the shell version in docs/app/sw.js for each deployment. Increment the clips cache version if replacing audio at existing URLs.
- Run `python3 scripts/build_travel.py` and commit the regenerated docs/app/travel.html. It inlines the same modules, CSS and WAVs for saved-page browsers.
- Run `node --test web/studio/engine.test.mjs`.
- With Playwright and its Chromium browser installed, run `node web/studio/browser.cjs` and `node web/studio/browser.cjs travel`. These serve a local site and inject a simulated FM-1. Set PLAYWRIGHT_MODULE or CHROMIUM to override the package path or executable. Append live to exercise the published site.
- For hardware verification, use a spare bank with a backup. Check clock, transport, note release, USB audio routing and microphone permissions on the device. Reopen the saved Travel page offline after restarting MIDIWeb and try loading sounds. Export a session before changing browser or deleting site data.
