# LOOM-8 Web Studio

## First session

Use the project strip to name a project, choose a take for the preview and save a version. The first launch migrates the original session and its takes. Duplicate and checkpoint share immutable PCM. Undo and redo work while stopped for the last 48 app snapshots. They cannot undo MIDI, flash or external file writes. Removing a take detaches it from this project, keeping the underlying audio for versions. Export before clearing browser data. Version 2 `.loomweb` includes audio and the attached device image, if present. Older files open in a separate project. Browser profiles do not share storage.

1. In **Sample → Library → Preview** enable **On beat** to cue a preview on the next bar. Auto tempo and Auto key adjust duration and pitch separately. **Fit** uses the app time stretcher, with a separate transposition to the tonic. Pitch and BPM are estimates. Set Unknown / 0 for drums or single hits. The FM-1 bank receives the trimmed source with slice markers. Assigning slices prefers a free bank, then free pads. Split a 32-slice take over two pages.
2. On **Play** choose an app pad or Keys and arm Pad REC. Start playback, play notes, then stop and use **Arrange → Steps → Options** to quantize the selected pad. Hold a step for velocity, pitch, filter, probability, timing and ratchets. Roll edits one note per pad per step. Patterns are numbered, banks are A–D. Length is per pattern. The step options set an independent pad cycle and project swing.
3. **Play → Progression** edits the chord loop. Select or drag chords, adjust duration, bass and individual voices, then arm Play with transport. Choose direct COND on the FM-1 without a leader and use REC on the device to record the sequence. Direct COND fits four notes. Use a pitched polyphonic track for wider voicings. The editor stores its own progression, it does not read the hardware's saved chord steps.
4. **Arrange → Scenes** launches a scene. Edit its name, color, pattern, default bars and restart behavior. Choose the desired pattern, levels, mutes, loops and a latched Perform effect, then Capture mix. Continue keeps the app step phase, restart returns to step 1. **Song** loops scene slots or a pattern chain. Reselect the plan after editing it. The song lives on the phone.
5. For a live set use **Perform → Macros**. Add an app effect, scene or several MIDI controls. Hold and Toggle return controls to the last known value, or From. Ramp moves from From to To over the chosen bars and leaves the MIDI targets at their endpoints. Use **Arrange → Automation** for repeating CC lanes. Draw on the graph or choose a curve and tap Apply. Enable the lane and MIDI output. These are app-side sixteenth-note lanes, independent of stored FM-1 automation.

## FM-1 setup

Use MIDIWeb Browser on iPhone. Use distinct track channels, reserve 9–11 for FX and master, set CLOCK to send and CC IN to absolute. Enable CC OUT for live knob feedback. Start with PLAY on the FM-1. Scene follow is opt-in. The Send MIDI switch enables mixer, scene, macro and automation output together and resets on disconnect or project load. Play instruments have their own routing. Unused scene slots can be created by Program Change. Choose next-bar switching for app song cues. Cue the first scene before starting. Avoid running two song arrangements at once.

Install the [current Companion firmware](https://similly.github.io/loom-companion/install/) for full FM-1 support. It reports the current scene, sends snapshots of mapped mixer controls and announces upcoming bar-based scene changes. A dash means unknown. Kit sends are relative offsets with a shared control. Track mutes are scene mutes. Use Capture and Recall explicitly. T1-end, immediate switches, older firmware, webview latency and missed clock messages can affect the downbeat. Test on hardware before relying on live timing.

Under **Projects → FM-1**, stop and save on the unit, choose a source slot and name your local copy. **Load** asks for a destination and saves any existing project under **Previous slot contents** before sending only that slot. Confirm with SEL. Select the slot on the unit before opening **Edit active project**. Use **Manage → Export .loom8** for external storage. **Import .loom8** accepts single projects and lets you choose a project from a standard backup. Samples are shared and stored separately.

**Projects → FM-1 → Full backup** handles complete standard-device images. Save on hardware and stop first. A restore replaces all project slots and presets, asks for device confirmation and keeps a pre-restore safety copy. After restarting, reconnect and restore the bank separately. Backups and versions stay in the current browser until exported. Do not disconnect during writes.

## Live editing

Use the current Companion firmware for the standard FM-1. Disarm recording, dismiss prompts and open **Arrange → FM-1 project editor**. Live and Follow FM-1 are enabled when the connected firmware supports live editing. Manual track or pattern selection pins the view. Auto-scroll follows the playhead. Live sends Notes, Locks and MOD to RAM and verifies each change. Undo, Redo and Revert apply to the current page or lane. Auto-save can persist changes after stopping. Disable Live for length changes and stop before saving. Song and Scenes use stopped saves.

Command 14 uses the command 12 payload with a RAM-only write. Read kind 7 returns slot, engine, transport, selection, scene, track pattern, playhead, MOD pattern and flags (dirty bit 0, auto-save bit 1). The [incremental patch](usb6.patch) applies to USB5 revision 1450ef69f4b62621fedeeee2391827bc060a8b8f. Build with `./build.sh --release 0.44-usb6`.

## Saving the current FM-1 project

Back up the device first. Load a project on the FM-1, save it to a slot, stop playback, disarm recording and dismiss prompts. Open **Arrange → FM-1 project editor** or the same command under **Menu**.

- **Notes** opens the active hardware pattern. Select T1–T8 or COND, pattern 1–8 and a 16-step page. Tap notes or drum hits, select a step number for velocity, gate and nudge, or insert one app chord. Zoom shows eight steps at a time. Pattern length applies across pages. Shortening a pattern leaves later steps stored. Conditions, tricks and per-hit settings stay on the device.
- **Song** edits up to 64 parts with scene, bars, ending and loop. App transfer copies scene numbers and durations only. **Scenes** edits pattern assignments and track mutes, including the MOD pattern assignment. Check empty scenes before using them.
- **Locks** changes the chosen track pattern. **MOD** changes a separate MOD pattern, including FX and master targets. Select a marked parameter to edit an existing lane. Draw, enter values, generate a curve or scale an app lane to the current range. Enabling MOD in the scene is a separate edit.
- **Save to FM-1** writes the displayed object and commits the whole current hardware project, including pending hardware edits. Each write checks the slot, engine and original object checksum. It cannot detect unrelated changes elsewhere in the project. The app reads back the object before displaying Verified. If interrupted, check the device and reload. There is no automatic retry or rollback.

## Firmware and verification

For the project editor apply [usb5.patch](usb5.patch) to a clean upstream checkout at `11ec22ed96e84dca00a643f6a97165a09941b3dc`. It includes USB4. Build in that checkout using `./build.sh --release 0.44-usb5`. For simulator tests build with `./build.sh --host` in `fm1-loom`, then run `node web/studio/device-host.mjs` from the companion root. Test on a backed-up device before relying on USB5 in live use.

After COND subscription the editor uses SysEx commands 11 (read), 12 (write) and 13 (reply) under the pad header. Requests include a transaction ID and an address (kind, track, two 7-bit groups for index, pattern). Writes include the previous and proposed CRC32 over address plus unpacked data, followed by the packed payload. The directory and parameter catalogue are read-only. The payload formats are defined in the patch and exercised by the simulator test.

The stable `docs/install/index.html` entry loads the current Companion firmware automatically. To publish an update, set the release version, source revisions, product ID and verified asset digests in `scripts/publish_installer.py`, then regenerate the installer and firmware files together. The installer verifies firmware and resources before enabling the user-confirmed update. For USB4, apply [usb4.patch](usb4.patch) to a clean `fm1-loom` checkout at `11ec22ed96e84dca00a643f6a97165a09941b3dc` with its submodules. Skip applying it if the local checkout already has the changes. Build using that repository's toolchain and `./build.sh --release 0.44-usb4`. No app launch installs firmware.

After the existing COND subscription the app requests one strip at a time with `F0 7D 50 44 08 strip F7` (1–11). The response is `F0 7D 50 44 09 strip [cc value]… F7`. The first request subscribes to `F0 7D 50 44 0A scene F7` for the next bar (1–32, 0 clears the cue). The normal COND message confirms the active scene. Run [mixer.xy](mixer.xy) through the firmware host simulator and check for eleven strip replies, a cue for scene 3, its confirmation and a clear.

## Build and test

GitHub Pages serves docs/app on the ios branch. Run the following from the repository root with Python 3 and a current Node.js.

- Edit docs/app/studio.js, engine.js, style.css or index.html. The [web sample catalog](SAMPLES.md) extends the original iOS selection independently. The browser libraries include the LOOM-8 sample bank codec and port discovery under MPL 2.0.
- Increment the shell version in docs/app/sw.js for each deployment. Increment the clips cache version if replacing audio at existing URLs.
- Run `python3 scripts/build_offline.py` and commit the regenerated docs/app/offline-template.html. It inlines the app modules and CSS for saved-page browsers.
- Run `node --test web/studio/*.test.mjs`.
- With Playwright and its Chromium browser installed, run `node web/studio/browser.cjs`. These serve a local site and inject a simulated FM-1. Set PLAYWRIGHT_MODULE or CHROMIUM to override the package path or executable. Append live to exercise the published site.
- For hardware verification, use a spare bank with a backup. Check clock, transport, note release, USB audio routing and microphone permissions on the device. Reopen the exported HTML from Saved Pages offline after restarting MIDIWeb and try loading sounds. Export a session before changing browser or deleting site data.
