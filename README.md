# LOOM-8 Companion

## Web Studio

Der aktuelle Web-Companion liegt in [docs/app](docs/app/index.html). Für MIDIWeb kannst du eine eigenständige Offline-HTML aus dem Studio exportieren. Die ältere Web-App unter `web/` bleibt separat.

- **Play** folgt dem FM-1 oder spielt App-Samples. Unter **Progression** kannst du Akkorde und Bassnoten bearbeiten und mit dem Transport spielen.
- **Sample** nimmt auf, schneidet und passt Sounds ans Projekt an. **Library** öffnet die Soundsammlung, **Mine** zeigt eigene Takes und ihre Pad-Zuordnung. Ziehe an der Wellenform zum Kürzen oder spiele in **Chop** die Slices vor dem Laden an.
- **Arrange** verbindet 16 Patterns mit bis zu 256 Steps, 32 Scenes, Song-Reihenfolge und MIDI-Automation.
- **Arrange → FM-1 project editor** lädt und speichert mit der aktuellen Companion-Firmware die Patterns der acht Spuren, Conductor, Scenes, Song, Parameter-Locks und MOD im aktuellen Hardware-Projekt. Vorab sichern und Aufnahme deaktivieren. Live sendet Noten, Locks und MOD während der Wiedergabe ins RAM. Follow FM-1 folgt Spur und Pattern. Zum Speichern stoppen. Auto-Save kann nach dem Stoppen selbst speichern.
- **Mix** steuert die App, acht Hardware-Spuren, Kits, FX und Master. **Perform** verknüpft Aktionen über Macros.
- Die Projektzeile öffnet Projekte, Versionen, Export und FM-1-Sicherungen. Ein Projektwechsel löst keinen Flash-Schreibvorgang aus.

[Handbuch](https://similly.github.io/loom-companion/app/guide.html?lang=de) · [Aktuelle Firmware](https://similly.github.io/loom-companion/install/) · [Bedienung, MIDI-Konfiguration und Testanleitung](web/studio/README.md)

## Native iPhone-App

**[Companion-Website · Installation, Firmware und erster Beat](https://similly.github.io/loom-companion/)**

Im Branch `ios` liegt die SwiftUI-App für iOS 17 und neuer. **[Loom8.xcodeproj](Loom8.xcodeproj)** in Xcode öffnen, ein Signing-Team wählen und das iPhone als Ziel einstellen. Der FM-1 kann die 16 Pads der aktiven iPhone-Bank per USB-MIDI spielen und ihren Sequenzer mit MIDI Clock steuern. Mit dem Firmware-Build **LOOM-8 0.44-USB3** gibt der FM-1 den Stereo-Ton der App außerdem direkt über USB am Kopfhörerausgang aus, während die zehn USB-Aufnahmekanäle unverändert bleiben.

**Live spielen** · Unter **Play** links das Instrument wählen. Mit **FM-1 · Aktiver Spur folgen** wechselt die App zwischen Kit, Slices, Keyboard und Akkorden. Wähle am Gerät **COND** für die direkte Akkordeingabe mit [USB3](https://github.com/Similly/fm1-loom/blob/usb-monitor/docs/USB-MONITOR.md). Die grüne Leiste zeigt die aktuelle Harmonie und öffnet die Spurübersicht. Aufnahme und Wiedergabe bleiben beim FM-1.

**Sampler** · Leeres Pad zum Aufnehmen halten. Vier Banken bieten 64 Pads. **Skip Back** holt abgeschlossene Takte zurück, **Freeze** nimmt ab der nächsten Eins auf. **Perform** bearbeitet den App-Mix und speichert ihn per Resampling auf einem neuen Pad. [Sampling mit dem FM-1](docs/IPHONE.md#fm-1-samplen-und-spuren-freimachen)

**Samples** · In **Sample → Samples** gibt es 1.500 Sounds in 27 Packs, darunter 400 Vocal- und Beatbox-Clips. 150 Essentials werden im unterstützten Browser offline gespeichert. Weitere Packs findest du unter **Discover**. Tippe auf eine Zeile zum Vorhören und auf den Stern zum Merken. **To pad** lädt eine Kopie auf das angezeigte freie Pad. **Chop** legt einen Take an und öffnet ihn mit editierbaren Schnittmarken. Die zehn Breaks mit BPM-Angabe laden im Loop-Modus mit Tempo-Sync. Starte sie per Pad oder Step. Die drei freien Breaks spielen als One-Shots.

Die 30 [Originalquellen im Katalog](iOS/Crates.bundle/index.json) sind bei Freesound als [CC0](https://creativecommons.org/publicdomain/zero/1.0/) gekennzeichnet. Die Clips stammen aus den HQ-MP3-Vorschauen, geschnitten und pegelangepasst als Mono-WAV mit 32 kHz. Im Browser führt der Name neben dem ausgewählten Sound zur Quelle. Die Lizenzangabe bezieht sich auf die Aufnahmen. Persönlichkeitsrechte können unabhängig davon gelten.

**Erster Loop** · Unter **Play → iPhone · Samplebank → Pads** die Kick auswählen, **Steps** öffnen und 1, 5, 9 und 13 einschalten. Ohne angeschlossenen FM-1 auf Play tippen. Mit Auto-Sync am FM-1 starten. Im **Mix** die einzelnen Samples regeln. Über **Samples zusätzlich spielen** kombinierst du FM-1 und lokale Samples. Der Sample-Loop läuft unabhängig weiter.

**[Installation und Workflow](docs/IPHONE.md)** · [Umsetzungsplan](docs/IOS-PLAN.md) · [Originalprojekt](https://github.com/alenauta/loom-companion)

Die folgenden Abschnitte beschreiben die ursprüngliche Web-App.

## Web companion

A phone companion for [LOOM-8](https://github.com/charlesvestal/fm1-loom), Charles Vestal's custom firmware for the
M-VAVE FM-1: record a sound (the phone's mic, a USB interface, or the FM-1's own USB audio), trim it, and send it to
the FM-1's sample bank over USB, with no computer in between.

**Open it:** https://alenauta.github.io/loom-companion/

Unofficial; not affiliated with M-VAVE or with the LOOM-8 project.

## Where it runs

| Device | Record | Send to the FM-1 |
|---|---|---|
| Android phone, Chrome, USB-C OTG cable | yes | yes |
| Computer, Chrome or Edge | yes | yes |
| iPhone, in the **MIDIWeb Browser** app, Lightning camera adapter (with power) | yes, if the app allows the microphone | yes (tested with the official Samples page) |
| iPhone, Safari or Chrome | yes | no: no Web MIDI on iOS browsers |

On iPhone, iOS may list the FM-1 under the name of another USB MIDI device used on the same port before (LOOM-8
reports no USB serial number). The app finds LOOM-8 by asking every port, so the name doesn't matter.

## What it does

- **Record**: any audio input, with a channel picker (the FM-1's USB audio has the master on 1–2 and tracks 1–8 on
  3–10), and a running tape of the last 30 s so you can grab something after it happened.
- **Edit**: waveform with trim handles, trim silence (against the take's own noise floor), root note detection, loop
  and bars. Preview plays through the loudspeaker (on iPhone the input pauses while it plays).
- **Chop**: auto (the hits it hears, with a sensitivity) or 4/8/16/32 even slices; edit slices by tapping the
  waveform, tap a numbered slice to hear it. A chopped take goes to the FM-1 as one sample with its slice points (the
  slice engine, slice 1 on F3); **split into takes** makes one take per slice instead (kits, one-shots).
- **Look**: light, dark or auto theme (the ◐ button).
- **FM-1**: read the sample bank, see how full it is, add takes, remove samples, leave out or put back LOOM-8's own
  sounds, pick the quality, and send. Every send saves the bank as it was on this device first (Restore puts it back).
- **Offline**: installable from Chrome; takes and backups stay on the device (IndexedDB).

The bank format and the USB-MIDI protocol are LOOM-8's own code (`app/web/samples/loom_samples.js` and fm1-base's
`web/fm1ports.js`, MPL-2.0), fetched at the commit in [`UPSTREAM_COMMIT`](UPSTREAM_COMMIT); this app adds the
recorder, the editor and the phone UI. See [`docs/PROTOCOL.md`](docs/PROTOCOL.md) for the protocol.

## Layout

| Path | What |
|---|---|
| `web/` | The web app (no build step: ES modules). `web/tools/fetch-upstream.sh` fetches the upstream files into `web/vendor/`. |
| `web/tests/` | Node tests: the audio helpers, and the whole FM-1 flow (connect, read, add, send, restore, erase) against a simulated FM-1 behind a fake Web MIDI, using upstream's real code. |
| `swift/` | `LoomKit` and `LoomMIDI`, the shared libraries for iOS and the CLI, with golden tests against upstream's JavaScript. |
| `iOS/`, `UITests/` | Native SwiftUI companion and simulator workflow tests. |
| `docs/PROTOCOL.md` | LOOM-8's USB-MIDI SysEx and sample bank format. |

```sh
web/tools/fetch-upstream.sh                     # once, and after changing UPSTREAM_COMMIT
python3 -m http.server -d web 8000              # then open http://localhost:8000
node --test 'web/tests/*.test.mjs'
(cd swift && swift test)                        # macOS 14+ or Linux, Swift 6
```

CI runs the web tests, the Swift tests on macOS and Linux, and a check that the Swift fixtures still match upstream.
Pushes to `main` that touch `web/` deploy the app to GitHub Pages.

## Sending to an FM-1

A send rewrites the FM-1's whole sample bank; the FM-1 goes quiet while it writes, so keep the cable in. The app saves
the bank as it was before every send (the last 10, under Backups on the FM-1 tab).

## License

MPL-2.0 (see `LICENSE`). Ported and fetched upstream files keep their copyright notices (Charles Vestal; fm1-base's
contributors).
