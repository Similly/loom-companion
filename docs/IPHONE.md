# LOOM-8 Companion für iPhone

Native SwiftUI-App für iOS 17 und neuer. Der FM-1 kann das iPhone als zusätzlichen Sampler spielen und den Takt vorgeben. Die App arbeitet lokal. Sie programmiert keine Firmware und ändert keine Projekte.

## Installieren

1. Im Ordner des Branches `ios` die Datei **Loom8.xcodeproj** mit Xcode 16 oder neuer öffnen. Das Swift-Paket liegt im Unterordner `swift`.
2. In Xcode unter **Settings → Accounts** den Apple Account hinzufügen, falls nötig. Unter **Loom8 → Targets → Loom8 → Signing & Capabilities** das eigene Team wählen. Automatisches Signieren ist voreingestellt. Falls die Bundle-ID vergeben ist, eine eigene eindeutige ID setzen.
3. iPhone anschließen, entsperren und mit dem Mac koppeln. Falls verlangt, unter **Einstellungen → Datenschutz & Sicherheit → Entwicklermodus** aktivieren und nach dem Neustart bestätigen.
4. Oben das Schema **Loom8** und das iPhone wählen, dann mit **⌘R** installieren. Nach dem Start die Debug-Sitzung beenden und die App über das Icon öffnen. Eine Entwicklungssignatur kann ablaufen. Dann über dasselbe Team und mit derselben Bundle-ID erneut starten. Die App vorher nicht löschen, sonst gehen lokale Takes und Sicherungen verloren.

[Apple zur Gerätesignatur](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices) · [Entwicklermodus](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device)

### Signatur erneuern

Beim [persönlichen Team](https://developer.apple.com/help/account/basics/about-your-developer-account) läuft das Profil nach sieben Tagen ab. Dasselbe iPhone entsperrt verbinden, im Projekt das bisherige Team und die Bundle-ID beibehalten, dann **⌘R**. Für eine lokale Teamvorgabe kann neben `Loom8.xcconfig` eine Datei `Signing.local.xcconfig` mit der Zeile `DEVELOPMENT_TEAM = DEINE_TEAM_ID` liegen. Git ignoriert diese Datei.

## Erste Session

1. **Pads** öffnet ein leeres Pattern mit vier lokal erzeugten One-Shots. Pad antippen und unten die gewünschten Sechzehntel aktivieren. Der Play-Button startet den lokalen Takt. Tempo und MIDI-Routing liegen hinter dem Regler-Symbol. Die Lautstärke vor dem ersten Test niedrig einstellen.
2. **Takes → Import** öffnet Dateien. Unter **Aufnahme** den Eingang aktivieren und Mikrofon oder USB wählen. Die rote Taste startet und beendet einen Take. Der Rückblick speichert die letzten 2 bis 30 Sekunden, soweit vorhanden. Der Puffer läuft nur bei aktivem Eingang und wird bei Quellenwechsel geleert. Aufnahme und Import sind auf zwei Minuten pro Clip begrenzt. Das Mikrofon wird erst bei Bedarf angefragt.
3. Einen Take zum Bearbeiten öffnen. Außen an den Griffen schneiden, für einzelne Frames **Feinschnitt** verwenden. Im markierten Bereich tippen, um Schnitte hinzuzufügen oder zu entfernen. **Auto** sucht Anschläge. Die nummerierten Felder spielen Slices vor. Nach Auswahl eines Slice ab Nummer 2 lässt sich dessen Beginn verschieben. **Sichern** behält das Original und die Schnittdaten. **Abbrechen** verwirft die Änderungen.
4. **Slices auf Pads verteilen** belegt bis zu 16 Pads ab Pad 01. Für 17–32 die zweite Gruppe wählen. Ein langes Drücken auf ein Pad öffnet seine Belegung. Ein leerer Pad-Platz lässt sich direkt antippen. Pro Pad gibt es eine Stimme mit eigenem Pegel, Mute und 16 Steps. Bei erneutem Anschlag derselben Stimme beginnt sie von vorn. Die Loop-Einstellung im Editor gilt für die Bank. Das Wiederholungssymbol steuert die Vorschau.
5. Über **Takes → … → WAV teilen** den Schnitt als Mono-WAV exportieren. Die App speichert eine lokale Session. Laufende Änderungen an der Hardware-Bank bleiben bis zum Senden nur im Arbeitsspeicher.

## USB-MIDI und Audio

- FM-1 mit LOOM-8 über ein USB-Datenkabel anschließen. Für Lightning eignet sich ein Kameraadapter mit Stromversorgung. Bei zu hoher Stromaufnahme einen aktiven USB-Hub verwenden. Andere Apps schließen, die denselben MIDI-Port belegen.
- In der App **FM-1 → Verbinden** wählen. Die App fragt die MIDI-Portpaare mit HELLO und PING ab. Der angezeigte Gerätename allein entscheidet nicht.
- Am FM-1 in den MIDI-Einstellungen **CLOCK → send** wählen. Am iPhone **Pads → Regler → MIDI Clock folgen** einschalten. Am FM-1 von vorn starten. Je sechs Clock-Impulse folgt ein Schritt. Ein Takt hat 16 Schritte. Stop beendet die laufenden Stimmen. Zum erneuten Synchronisieren am FM-1 stoppen und wieder starten. Für unabhängiges Üben die Clock am iPhone ausschalten.
- Für zusätzliche One-Shots am FM-1 die **MIDI-Engine** einer Spur verwenden und den Sendekanal auf den Eingangskanal der App legen. Standard ist Kanal 1 mit Noten 36–51 ab C2. Die Tasten der Hardware und der Sequencer können die Pads per Note On mit Velocity auslösen. Bei doppelten Anschlägen einen eigenen Kanal wählen oder die entsprechenden iPhone-Steps deaktivieren.
- Mit der Firmware-Variante **LOOM-8 0.44-USB** (`USB PORT` auf `standard`, `BT AUDIO` auf `off`) sendet iOS den Ton der Companion-App über dasselbe USB-Kabel direkt auf den Kopfhörerausgang des FM-1. Den Anteil des iPhones am FM-1 unter **GLO → SEL → SETTINGS → USB RETURN** mit **ALGORITHM** in 5-%-Schritten zwischen `mute` und `100 %` einstellen (Startwert `50 %`). **MASTER** regelt die gemeinsame Summe. Mit der unveränderten Standard-Firmware gibt das iPhone die Pads über die aktive iOS-Audioroute aus (Bluetooth-Audio kann hörbar verzögern).
- Für die Aufnahme am FM-1 **USB AUDIO** auf einen Mehrkanalmodus stellen. Wenn iOS zehn Eingänge anbietet, enthält Kanal 1/2 den Mix und 3–10 die Spuren 1–8. Bei **LOOM-8 0.44-USB** liegt die USB-Zuspielung hinter dem Aufnahmeabgriff, sodass du gleichzeitig iPhone-Pads am FM-1 abhören und saubere Spuren vom FM-1 sampeln kannst.
- Die App reagiert auf das An- und Abstecken von USB-Audio sowie auf den Wechsel zwischen Wiedergabe und Aufnahme automatisch. Lass die App im Vordergrund – sie stoppt bei Wechsel in den Hintergrund oder einer Audio-Unterbrechung. Bei USB-Abbruch die MIDI-Verbindung neu herstellen und die Bank bei Bedarf erneut lesen.

[LOOM-8-Handbuch zu MIDI und Aufnahme](https://github.com/charlesvestal/fm1-loom/blob/6629783/docs/MANUAL.md#midi-over-usb-and-the-jack)

## Samplebank der Standard-Firmware

Für Live-Pads ist kein Banktransfer erforderlich. Die Flash-Bank hat 32 eigene Slots und 198 KiB Nutzdaten. LOOM-8 SD verwendet ein anderes Speicherverfahren. Die App verwaltet keine Karten.

1. **FM-1 → Samplebank lesen**. Zur Sicherheit **Gelesene Bank sichern** wählen und die Sicherung über das Teilen-Symbol außerhalb der App ablegen.
2. Mit **+ Take** hinzufügen. Neue Samples werden als Schnitt übernommen. Bei späteren Änderungen den Take neu hinzufügen. Slices bleiben als ein Sample mit Startpunkten erhalten, ab F3. Für einzelne Kit-Sounds im Editor **In einzelne Takes teilen** wählen. Bei zu kurzen Slices die Schnittpunkte verändern oder eine höhere Rate wählen.
3. Qualität und Platz prüfen. Auto probiert 22.050, 16.000 und 11.025 Hz. Vorhandenes Samplematerial bleibt kodiert. Werksklänge werden aus der gelesenen Bank lokal zwischengespeichert. Fehlen sie, eine eigene vollständige Bankdatei oder ein eigenes `.loom8`-Backup mit Werksklängen auswählen. Die App lädt keine Sounds nach.
4. Wiedergabe am FM-1 stoppen. **Bank senden** ersetzt nach Bestätigung die gesamte Bank. Auch beim Restore wird die aktuelle nicht leere Bank zuerst lokal gesichert. Zehn Sicherungen bleiben erhalten. Bei einem Konflikt mit dem zuletzt gelesenen Stand wird der Vorgang abgebrochen. Während des Schreibens bleibt der FM-1 kurz stumm. Kabel eingesteckt lassen, App offen lassen und kein Projekt speichern. Verschobene Slots können vorhandene Projekte anders klingen lassen.
5. Nach dem Schreiben die Rückmeldung **Übertragen und geprüft** abwarten. Bei einem Fehler Verbindung prüfen und die Bank neu lesen. Wenn nötig unter **Sicherungen → Restore** die vorherige Bank zurückspielen. Eine Sicherung enthält nur die Samplebank.

## Testen

```sh
(cd swift && swift test)
xcodebuild -project Loom8.xcodeproj -scheme Loom8 -destination 'platform=iOS Simulator,name=iPhone 17' -parallel-testing-enabled NO test
xcodebuild -project Loom8.xcodeproj -scheme Loom8 -configuration Release -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO build
```

Der UI-Test verwendet im Debug-Build ein separates Datenverzeichnis. Der letzte Befehl prüft die Kompilierung für iPhone-Hardware. Zum Installieren ist die Signatur aus dem ersten Abschnitt nötig.

Für die Abnahme am eigenen Gerät zuerst ohne Schreibzugriff den Start auf der Eins, Stop, Tempowechsel, Anschlagstärke, Spannungsversorgung und Audiokanäle prüfen. Anschließend eine gesicherte Testbank mit einem einzelnen neuen Sample übertragen und zurückspielen. Die Tests im Simulator können weder USB-Latenz noch Flash-Schreibvorgänge am Gerät bestätigen.
