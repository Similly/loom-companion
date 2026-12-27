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

1. Unter **Play → iPhone · Samplebank → Pads** eine Kick antippen, dann auf **Steps**. Im **Sequencer** unten 1, 5, 9 und 13 einschalten. **Play** startet das Pattern im internen Takt. Bei verbundenem FM-1 mit Auto-Sync startet **PLAY am Gerät**. Tippe auf die nächste Spur, um sie zu hören und ihre Schritte zu bearbeiten.
2. **Sampler → Quelle** öffnen. Unter **Eingang** auf **Aktivieren** tippen und Mikrofon oder USB wählen. Im Mehrkanalmodus des FM-1 stehen der Mix und T1 bis T8 zur Verfügung. **App-Mix** nimmt die iPhone-Pads, Keys und Chords inklusive Performance-Effekten auf. **Beide** mischt die gewählte Eingangsquelle dazu. Am Kopfhörer des FM-1 hörst du den USB Return, ohne den Eingang in der App erneut abhören zu müssen.
3. Ein leeres Pad halten und loslassen. Es ist jetzt belegt. Alternativ die rote Taste antippen, spielen und stoppen. So nimmt die App bis zu 119 Sekunden auf das nächste freie Pad auf. Eine belegte Taste spielt den Sound. Über das Stapelsymbol kannst du ein Pad neu belegen oder leeren.
4. Über **Sampler → Takes → Import** Audiodateien öffnen. Über **… → WAV teilen** kannst du den Schnitt exportieren. Samples und Mitschnitte werden als Mono gespeichert, das Panorama hörst du beim Spielen im Stereomix.
5. Über die Pfeiltaste neben den Banken aktivierst du das Sortieren. Ziehe ein Pad auf ein anderes oder tippe nacheinander Quelle und Ziel an. Dazwischen kannst du die Bank wechseln. Bestätige Kopieren oder Verschieben. Das Ziel einschließlich seiner Steps und Klangwerte wird ersetzt.

## FM-1 samplen und Spuren freimachen

1. **CLOCK → send** und einen Mehrkanalmodus für **USB AUDIO** am FM-1 wählen. Im Sampler den Eingang aktivieren und beispielsweise **FM-1 · T3** wählen. Bei Stereoaufnahme stehen nur die beiden Mixkanäle zur Verfügung. Zur Kontrolle eine Note spielen und auf die Wellenform achten.
2. Am Gerät **PLAY** drücken. Wähle 1, 2, 4 oder 8 Takte. **Skip Back** nimmt die letzten vollständig abgeschlossenen Takte aus der laufenden Session. Das geht auch über das Rückblicksymbol im Play-Tab. Bei Quellenwechsel erst wieder genügend Takte aufnehmen. Für einen Rückblick ohne Clock unter **Quelle → Aufnahme & Sekunden-Rückblick** 2 bis 30 Sekunden sichern.
3. **Freeze** startet auf der nächsten Eins. Das Ergebnis landet als tempoangepasster Loop auf einem freien Pad. Die App startet es ab der nächsten verfügbaren Taktgrenze. Taktgrenzen beziehen sich auf 16 Sechzehntel im 4/4-Takt. Die zeitliche Übereinstimmung von USB und internem Ton hängt auch von der Audio-Hardware ab.
4. Das Original am Gerät bleibt aktiv. Prüfe den Loop und schalte erst dann die Originalspur am FM-1 stumm. Speichere das ursprüngliche Pattern, bevor du es änderst. Das iPhone bleibt für die Loop-Wiedergabe erforderlich. Unter **Sound** lässt sich der automatische Start pro Pad abschalten. **Loop aus** stoppt die sequenzierten iPhone-Stimmen.

## Chop und Sound

- **Chop** öffnet den Editor. Ziehe die äußeren Griffe zum Trimmen. Mit zwei Fingern zoomen und den sichtbaren Ausschnitt über den Regler verschieben. Ein Tipp setzt oder entfernt einen Marker, Ziehen verschiebt ihn.
- **Auto** sucht Anschläge. 4, 8, 16 oder 32 teilt gleichmäßig. **Grid** setzt Marker passend zum angegebenen Tempo. **Tap** startet die Vorschau, jeder weitere Tipp schneidet an der laufenden Position. Bis zu 32 Slices sind möglich. Zum Vorhören eine Slice-Nummer antippen.
- **Slices auf Pads verteilen** ersetzt die Belegung ab Pad 01 der aktuellen Bank. Für 17–32 die zweite Gruppe und bei Bedarf vorher eine freie Bank wählen. Im Editor kannst du außerdem den Grundton erkennen und den bearbeiteten Take zur FM-1-Bank hinzufügen. Erst **Bank senden** mit Bestätigung schreibt auf das Gerät.
- **Sound** ändert das Pad unabhängig von anderen Pads mit demselben Take. Stelle One Shot, Gate oder Loop, Reverse, Choke-Gruppe, Pitch, Fine, Pegel, Pan, Hüllkurve, Filter und Klangfarbe ein. **BPM erkennen** schätzt den Puls. Bei halbem oder doppeltem Tempo manuell korrigieren. **Time-Stretch** passt die Dauer an die Clock an. Große Tempoänderungen können körnig klingen.
- **COND · Grundton folgen** versetzt das Pad vom eingetragenen Sample-Grundton zum tiefsten aktuellen COND-Ton in der nächstgelegenen Oktave. Bei Keys und Chords übernimmt die App stattdessen die Tonart des FM-1. Für ein tonales Sample den Grundton unter **Chop** prüfen.

## Spielen und arrangieren

- **BANK A–D** umfasst 64 Speicherplätze in vier Gruppen. Ein Bankwechsel lässt laufende Patterns und Loops weiterspielen. Die aktuelle Bank gilt auch für Play, MIDI In, Sequencer und Mix. Die App liest ältere Sessions in Bank A ein und legt vor dem ersten Speichern eine Kopie der früheren Projektmetadaten an.
- **Perform** bearbeitet den iPhone-Mix. Eine Effektfläche halten oder im XY-Feld horizontal den Effektparameter und vertikal den Mix steuern. Loslassen beendet den Effekt. **Resample** starten, spielen und wieder stoppen, um den bearbeiteten Ton auf dem nächsten freien Pad zu speichern. Um den externen FM-1 mit Effekten zu bearbeiten, zuerst das Signal auf ein Pad aufnehmen. Bei **Beide** bleibt der direkt aufgenommene Eingang trocken.
- Für individuelle Step-Werte im Sequencer eine große Step-Taste lange drücken und **Step-Klang** wählen. Pitch, Velocity und Cutoff gelten nur für diesen Schritt des gewählten Patterns.
- **Play** zeigt links das Instrument und rechts die Spielfläche. Tippe auf den Namen, um der aktiven FM-1-Spur zu folgen, eine feste Spur zu wählen oder die iPhone-Samplebank zu spielen. **Samples zusätzlich spielen** ergänzt die FM-1-Spur um lokale Samples. Die diagonalen Pfeile öffnen und schließen die Vollbildansicht.
- **Sequencer** spielt ausschließlich iPhone-Samples. Jede belegte Pad-Nummer hat eine Zeile. Tippe direkt ins Raster oder wähle den Spurnamen und nutze die großen Tasten unten. Über **…** kannst du den sichtbaren Takt füllen oder leeren. Der gebogene Pfeil nimmt die letzte Step-Änderung zurück.
- **PAT A–D** sind vier direkt umschaltbare Patterns mit gemeinsamem Kit, Mixer und Länge. Das Menü **16 Steps** bietet 16, 32 oder 64 Schritte und eine Kopierfunktion. Bei längeren Patterns wählst du den zu bearbeitenden Takt. Die Wiedergabe durchläuft alle Takte. Kürzen blendet spätere Takte aus. Sie bleiben beim Verlängern erhalten. **Pad leeren** entfernt seine Noten aus allen vier Patterns.
- **Mix** regelt den iPhone-Pegel und die einzelnen Samples. **M** schaltet eine Spur stumm. **S** schaltet eine oder mehrere Spuren solo. **Alle hörbar** hebt beides auf. Solo gilt für die aktuelle Sitzung. Der App-Mix ändert keine Lautstärke auf dem FM-1.
- **Loop** schaltet die automatischen Sample-Trigger aus und lässt die Clock und die Pads aktiv. Beim Einschalten im laufenden Pattern setzt der Loop am nächsten 16er-Takt ein. Das Lauflicht zeigt auch bei ausgeschaltetem Loop die Position.

## USB-MIDI und Audio

- FM-1 über ein USB-Datenkabel anschließen. Für Lightning eignet sich ein Kameraadapter mit Stromversorgung. Bei zu hoher Stromaufnahme einen aktiven USB-Hub verwenden. Andere Apps schließen, die denselben MIDI-Port belegen.
- Oben **FM-1 verbinden** antippen. Wenn der FM-1 nicht antwortet, öffnet sich die Geräteansicht mit einer Erklärung und der Möglichkeit, es erneut zu versuchen. Am Gerät **CLOCK → send** einstellen. Unter **Timing & MIDI** (Regler neben Loop) lässt **FM-1 automatisch** das iPhone ohne Gerät intern laufen. Bei einer Verbindung wartet es auf den Start am FM-1. **Intern** verwendet immer das Tempo des iPhones.
- Wenn der FM-1 bereits läuft und der Start fehlt, auf der nächsten Eins **Eins** antippen. Die App startet mit dem nächsten Clock-Impuls. Für einen exakten gemeinsamen Start am FM-1 stoppen und neu starten. Die App sendet selbst keine MIDI Clock.
- **MIDI In** ist unabhängig vom Pad-Ziel. Standard ist Aus. Wähle z. B. Kanal 8 für einen FM-1-Track mit der Engine **midi**. Ab der Eingangsnote C2 (36) spielt er alle 16 App-Pads. **Alle Kanäle** kann auch die internen FM-1-Spuren hörbar mittriggern.
- Mit der [Firmware 0.44-USB3](https://github.com/Similly/fm1-loom/tree/usb-monitor) nutzt die App die tatsächlichen Spurkanäle. USB2 unterstützt bereits die Instrumentenerkennung. Mit Builds vor USB2 wählst du die Spielfläche selbst. T1–T8 nutzt dann Kanal 1–8. **Aktive Spur** nutzt Kanal 16. Am Gerät **OTHER CHANNELS → play selected** einstellen und Kanal 16 frei lassen.
- Eintreffende Noten des Ziels lassen die Pads aufleuchten. Bei ausdrücklich aktiviertem MIDI-Eingang hat das Sample auf dem gewählten Eingangskanal Vorrang. Eingehende Noten werden nie zurückgesendet.
- Mit der Firmware-Variante **LOOM-8 0.44-USB3** (`USB PORT` auf `standard`, `BT AUDIO` auf `off`) sendet iOS den Ton der Companion-App über dasselbe USB-Kabel direkt auf den Kopfhörerausgang des FM-1. Den Anteil des iPhones am FM-1 unter **GLO → SEL → SETTINGS → USB RETURN** mit **ALGORITHM** in 5-%-Schritten zwischen `mute` und `100 %` einstellen (Startwert `50 %`). **MASTER** regelt die gemeinsame Summe. Mit der unveränderten Standard-Firmware gibt das iPhone die Pads über die aktive iOS-Audioroute aus (Bluetooth-Audio kann hörbar verzögern).
- Für die Aufnahme am FM-1 **USB AUDIO** auf einen Mehrkanalmodus stellen. Wenn iOS zehn Eingänge anbietet, enthält Kanal 1/2 den Mix und 3–10 die Spuren 1–8. Bei **LOOM-8 0.44-USB3** liegt die USB-Zuspielung hinter dem Aufnahmeabgriff, sodass du gleichzeitig iPhone-Pads am FM-1 abhören und saubere Spuren vom FM-1 sampeln kannst.
- Die App reagiert auf das An- und Abstecken von USB-Audio sowie auf den Wechsel zwischen Wiedergabe und Aufnahme automatisch. Lass die App im Vordergrund – sie stoppt bei Wechsel in den Hintergrund oder einer Audio-Unterbrechung. Bei USB-Abbruch die MIDI-Verbindung neu herstellen und die Bank bei Bedarf erneut lesen.

[LOOM-8-Handbuch zu MIDI und Aufnahme](https://github.com/charlesvestal/fm1-loom/blob/6629783/docs/MANUAL.md#midi-over-usb-and-the-jack)

## Samplebank der Standard-Firmware

Für Live-Pads ist kein Banktransfer erforderlich. Die Flash-Bank hat 32 eigene Slots und 198 KiB Nutzdaten. LOOM-8 SD verwendet ein anderes Speicherverfahren. Die App verwaltet keine Karten.

1. Oben auf den verbundenen **FM-1** tippen oder **… → FM-1 & Samplebank** öffnen. **Samplebank lesen** wählen. Zur Sicherheit **Gelesene Bank sichern** wählen und die Sicherung über das Teilen-Symbol außerhalb der App ablegen.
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


## FM-1 live spielen

1. **Play** öffnen und links **FM-1 · Aktiver Spur folgen** wählen. Beim Verbinden mit USB3 wechselt die App aus der Samplebank zur aktiven Spur. Du kannst im Instrumentenmenü jederzeit zurück zur Samplebank oder eine Spur fest auswählen. Der laufende Sample-Loop bleibt davon unabhängig.
2. Am Gerät die Spur wechseln. Ein Kit öffnet elf Pads mit Velocity und Repeat. Für Repeat bei laufendem Transport ein Pad halten. Slice zeigt die verfügbaren Slices, Mono-Synths öffnen Keys, polyphone Synths Chords. Über das rechte Menü wechselst du die Spielfläche oder kehrst zur Automatik zurück.
3. **Keys** spielt zwei Oktaven. Quer gehalten liegen beide nebeneinander. Weiter unten anschlagen erhöht die Velocity. **Skala** beschränkt die Tasten auf die aktuelle Tonleiter.
4. **Chords** bietet pro Tonleiterstufe eine Taste. Eine Taste halten und mit dem zweiten Finger im Kreis ziehen. **Hold** hält den Akkord bis zum erneuten Antippen oder Wechsel. Das Stoppsymbol neben der Oktave beendet das Live-Spiel. Mono-Synths spielen den Grundton.
5. Über die Spieloptionen kannst du eine unabhängige Bassspur mit eigenem Kanal wählen. Sie spielt den Grundton mit. Der App-Bass pausiert bei Kanalüberschneidungen, für Führungs- und Folgespuren und bei direkter COND-Eingabe. Für eine rhythmisch eigene Basslinie nutze den FM-1.
6. Bei **Samples zusätzlich spielen** erklingt auch das ausgewählte lokale Sample. Außerhalb von zwei Oktaven um seinen Grundton versetzt die App die lokale Stimme oktavweise in den verfügbaren Bereich.

## Conductor mit USB3

1. Aktiver Spur folgen. Am FM-1 mit **ALGORITHM** über T8 hinaus zu **COND** drehen. Unter **EDIT** am Gerät Tonart und Skala setzen. Über Regler 3 **Hear** eine klingende Spur zum Vorhören wählen. COND selbst hat keinen Klangerzeuger.
2. Einmal auf die grüne COND-Leiste tippen, um Szene, Führung, Hear und die Modi aller acht Spuren zu sehen. Bei Szenenwechseln übernimmt die App Tonart und Skala. Die Instrumente und ihre Einstellungen verwaltest du am Gerät.
3. Für eine Bassbegleitung auf T2 eine Basslinie am FM-1 programmieren und unter **EDIT → SEL → Follows Conductor** auf **Diatonic** setzen. Für Flächen bietet sich **Harmony**, für Arpeggios **Degree** an. Beim Spielen des Conductors folgen die laufenden Patterns.
4. Ohne führende Spur werden die Akkordtasten direkt auf COND gespielt. **REC + PLAY** am FM-1 zeichnet sie live auf. Für einzelne Schritte bei gestopptem Transport **REC** antippen, Hold ausschalten und den Akkord jeweils loslassen. Der tiefste Ton bestimmt den Grundton. Für die vier Speicherplätze entfällt beim Nonenakkord die Quinte.
5. Ist unter **COND → EDIT → Follow** eine Führung gewählt, spielt die App diese Spur per MIDI. Die COND-Steps pausieren, bis du die Führung am Gerät deaktivierst. Für direkte COND-Aufnahme muss die Leiste **COND** ohne „T… führt“ anzeigen und links **Conductor** stehen.
