# LOOM-8 für iPhone · Umsetzungsplan

Basis ist alenauta/loom-companion 72af589 mit der lokalen Swift-Bibliothek. Abgleich mit charlesvestal/fm1-loom 6629783. Ziel ist das Standardmodell mit Flash-Samplebank und iOS 17 oder neuer. LOOM-8 SD verwendet ein anderes Speicherverfahren.

1. **Verbindung und Zeitbasis.** Über CoreMIDI das Gerät per HELLO und PING erkennen. Am bestätigten Port SysEx, Noten, MIDI Clock mit 24 Impulsen pro Viertel und Transport getrennt verarbeiten. FM-1 als Master, lokaler Probelauf ohne Gerät. Bei USB-Verlust anhalten.
2. **Spielen.** 16 anschlagdynamische One-Shot-Pads am iPhone, ein Takt mit 16 Schritten pro Pad, Kanal und Startnote wählbar. Im Live-Betrieb keine Flash-Schreibvorgänge. Samples vorladen. Padbelegung, Schritte und Pegel lokal sichern.
3. **Aufnehmen.** Mikrofon oder USB, Mix oder Einzelkanal, Pegel, rückwirkend bis 30 Sekunden, Dateiimport und WAV-Export. Aufnahmen und Schnittdaten offline und getrennt speichern.
4. **Schneiden.** Wellenform, nichtdestruktive Auswahl, Stille entfernen, Tonhöhe, Loop und Taktzahl. Transienten, gleichmäßige und manuelle Slices. Vorhören, auf Pads verteilen oder als einzelne Takes sichern.
5. **Übertragen.** Erst vollständige Bank lesen. Reihenfolge, Werksklänge, Speicherbedarf und Qualitätsstufe lokal planen. Vor Schreiben Zustand erneut prüfen, Backup atomar sichern, anschließend zurücklesen und vergleichen. Bei Fehlern sperren, bis neu gelesen wurde.
6. **Prüfen.** Swift-Tests gegen Referenzdaten und simulierten FM-1, Build für Simulator und iPhone, UI-Prüfung. Getrennte Abnahme am Gerät mit echter USB-Verbindung, Stromversorgung, Latenz, Mehrkanalaufnahme und Restore einer Testbank. Keine automatischen Schreibtests am physischen FM-1.
