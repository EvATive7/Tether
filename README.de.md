# Tether

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Français](README.fr.md) | **Deutsch** | [Español](README.es.md)

Sprich vom Smartphone aus mit den Agents auf dem eigenen Computer. Das Smartphone erreicht den Paseo-Daemon auf dem Computer über das [Paseo](https://paseo.sh)-Relay; jede Unterhaltung entspricht einem Agent auf diesem Computer (Claude Code / Codex / Pi), der im gewählten Arbeitsbereich Dateien liest und schreibt und Befehle ausführt.

Vorbild für das Erlebnis ist die Claude-App für Mobilgeräte: flüssig, schnell, angenehm gesetzt.

## Stand

**Paseo-Integrationsphase**: echtes Pairing, Verbindungen zu mehreren Computern, Synchronisierung von Verzeichnis und Timeline, SQLite-Cache, Senden und erneutes Senden von Nachrichten, Berechtigungen, Abbrechen, Anhänge und Modellkonfiguration sind umgesetzt. E2E-Tests gegen einen echten Daemon auf einem Android-Gerät oder Emulator stehen noch aus.

Die App ist in 8 Sprachen verfügbar: Englisch, vereinfachtes Chinesisch, traditionelles Chinesisch, Japanisch, Koreanisch, Spanisch, Französisch und Deutsch.

## Design

- Es wird immer in **einem Arbeitsbereich auf einem Computer** gearbeitet; gewechselt wird über die obere Leiste oder den Kopf der Seitenleiste. Computer werden im Einstellungsbildschirm per QR-Code gepaart.
- Eine Unterhaltung = ein Agent. Der Provider ist nach dem Start einer Unterhaltung festgelegt; änderbar sind nur Modell, Denkintensität und Berechtigungsmodus.
- Angezeigt werden nur Unterhaltungen, die aus dieser App oder aus dem Vordergrund von Paseo gestartet wurden; Sub-Agents und Hintergrund-Agents bleiben verborgen.
- Anhänge: Bilder und Dateien (zuerst auf den Computer hochgeladen, dann mit der Nachricht gesendet).
- Nachrichten, die während der Arbeit des Agents gesendet werden, folgen einer Einstellung: in die Warteschlange für nach dem Durchlauf (Standard), den laufenden Durchlauf steuern oder unterbrechen und neu beginnen. Wartende Nachrichten lassen sich bearbeiten oder löschen.
- Das Eingabefeld bietet die Slash-Befehle der Sitzung und zeigt die Kontextnutzung; Modellauswahl und Einstellungen zeigen die Tarifnutzung des Providers.
- Ein Ordner-Button im Chat-Kopf durchsucht den Arbeitsbereich schreibgeschützt; Text, Markdown und Bilder werden in der App angezeigt, und jede Datei lässt sich über das Teilen-Menü herunterladen.

## Protokollzuordnung

| Funktion | Protokoll (`@getpaseo/protocol`) |
|---|---|
| Pairing | QR-Code / `ConnectionOfferV2` in `#offer=` : `serverId`, `daemonPublicKeyB64`, `relay.endpoint` |
| Nachricht senden | `send_agent_message` (`images` als Base64, `attachments` enthält `uploaded_file`) |
| Datei hochladen | `file.upload.request` |
| Modell / Denken / Modus | `set_agent_model_request` / `set_agent_thinking_request` / `set_agent_mode_request` |
| Unterbrechen | `cancel_agent_request` |
| Senden während der Ausführung | `activeTurnBehavior`: `interrupt` / `steer` / `queue` |
| Angezeigte Unterhaltung | `client_heartbeat` (`deviceType: "mobile"`) |

## Verzeichnisse

```
src/app/      Routen: Start (Seitenleiste + Chat), Einstellungen, Scan, Bildbetrachter
src/i18n/     i18next-Setup, Sprachauflösung, JSON je Sprache (Englisch ist die Quelle)
src/shell/    Seitenleiste, Chat-Hülle, Wechsel von Computer und Arbeitsbereich
src/chat/     Nachrichtenliste, Nachrichtenzeilen, Markdown, Eingabe, Anhänge und Modell-Sheets
src/ui/       gemeinsame Komponenten: Druckfeedback, Bottom-Sheet, Toast, Haptik
src/store/    Zustand-Zustand
src/paseo/    Pairing, sicherer Verbindungspool, Protokolladapter, Runtime und SQLite-Cache
src/theme/    Farben, Schriftskala, Radien, Spring-Parameter
```

## Entwicklung

Voraussetzungen: Node.js, das Android SDK (mit gesetztem `ANDROID_HOME`) und ein Telefon mit aktiviertem USB-Debugging oder ein Emulator.

```bash
npm install                  # Abhängigkeiten installieren
npx expo run:android --device --app-id com.evative7.tether.debug   # Debug-Variante bauen und installieren (erstes Mal / native Änderungen)
npx expo start --dev-client  # im Alltag: Metro für den installierten Debug-Build starten
npx tsc --noEmit && npx expo lint && npm test   # vor dem Commit
```

`expo run:android` installiert die Debug-Variante „Tether Debug“ (`com.evative7.tether.debug`), die neben dem Release-Build auf demselben Telefon laufen kann. Mit `--app-id` startet die CLI sie unter ihrem Paketnamen mit `.debug`-Suffix.

**Abhängigkeiten hinzufügen**: immer `npx expo install <Paket>` verwenden, nie `npm install <Paket>` — so wird die zum Expo SDK passende Version gewählt. `npx expo install --check` findet unpassende Versionen, `--fix` behebt sie. Ein Paket mit nativem Code (auch `expo-dev-client` selbst) braucht danach einmal `expo run:android`.

**Im Alltag**: Reine JS-Änderungen brauchen keinen nativen Neubau. Die Debug-Variante einmal installieren, dann `npx expo start --dev-client` starten. Das Terminal zeigt den Bundling-Fortschritt und die Logs der App und kennt diese Tasten:

- `j` öffnet die React Native DevTools (Konsole, Breakpoints, Netzwerk, React-Komponenten)
- `r` lädt die App neu
- `m` öffnet das Entwicklermenü auf dem Telefon (Schütteln geht auch)
- `--clear` in der Befehlszeile startet mit leerem Metro-Cache

Bei USB-Verbindung `adb reverse tcp:8081 tcp:8081` ausführen, damit die App Metro auf dem Rechner erreicht (nach erneutem Anstecken wiederholen).

`expo run:android` nur erneut ausführen, wenn sich native Abhängigkeiten oder Config-Plugins (`app.json`) ändern. Release-Builds sind bauartbedingt langsamer — R8, Ressourcen-Shrinking und PNG-Crunching —, daher beim Entwickeln die Debug-Variante nutzen.

**Port 8081 belegt**: Meldet Metro `Port 8081 is being used by another process`, läuft noch ein altes Metro. Beenden Sie es, statt den Port zu wechseln, denn `adb reverse` und der Dev-Client erwarten 8081:

```powershell
Get-NetTCPConnection -LocalPort 8081 -State Listen | ForEach-Object { taskkill /PID $_.OwningProcess /T /F }
```

## Veröffentlichung

Ein gepushter annotierter Tag `v*` veröffentlicht eine Version: GitHub Actions liest die Versionsnummer aus dem Tag, führt Typprüfung, Lint und Tests aus, baut eine signierte Release-APK (nur arm64-v8a) und hängt sie an das GitHub-Release. Die Versionsnummer wird nie von Hand geschrieben; Details in [AGENTS.md](AGENTS.md#version-management).

Benötigte Repository-Secrets: `KEYSTORE_BASE64` (Release-Keystore als Base64), `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`.

### Stolperfallen

- **Lange Pfade unter Windows**: Die Pfade der C++-Zwischendateien von gesture-handler überschreiten 260 Zeichen und ninja meldet `Filename longer than 260 characters`. `plugins/with-short-object-paths.js` verschiebt das C++-Staging-Verzeichnis jedes nativen Moduls auf einen kurzen, stabilen Pfad `~/.tcxx/<hash>` — außerhalb von `%TEMP%`, sodass Speicheroptimierung und Datenträgerbereinigung ihn nicht löschen und einen vollständigen nativen Neubau erzwingen. Mit `TETHER_CXX_DIR` lässt sich dieses Elternverzeichnis verschieben. `-DCMAKE_OBJECT_PATH_MAX` hilft nicht (CMake ignoriert Werte unter 128), deshalb wird es nicht mehr übergeben. Auch kein `subst` für kurze Laufwerksbuchstaben verwenden: Liegt das Projekt im Laufwerksstamm, findet das Expo-Autolinking `package.json` nicht, und eine Zuordnung auf die übergeordnete Ebene kollidiert mit den ursprünglichen Pfaden im Gradle-Cache.Die Objektpfade enthalten weiterhin den Projektpfad – das Checkout also nicht zu tief ablegen, sonst ist das Limit weiterhin erreichbar.
- **Langsame Builds unter Windows**: Microsoft Defender prüft jede Datei, die Gradle, CMake und Metro schreiben. Die Build-Verzeichnisse auszunehmen bringt am meisten — einmal in einer Administrator-PowerShell ausführen:

  ```powershell
  Add-MpPreference -ExclusionPath (Get-Location)
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.gradle"
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.tcxx"
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.paseo\worktrees"
  Add-MpPreference -ExclusionPath (Join-Path (Get-Location) '.metro-cache')
  ```

  `plugins/with-gradle-performance.js` gibt Gradle mehr Speicher, aktiviert den Build-Cache und UTF-8-Ausgabe, und `metro.config.js` hält den Metro-Cache in `<Projekt>/.metro-cache` statt in `%TEMP%`. Release-Builds bündeln das JavaScript trotzdem jedes Mal neu: Die Gradle-Bundle-Task von React Native übergibt `--reset-cache` (hier rund 100 s), während ein warmer Cache `expo start` und `expo export` auf Sekunden bringt.Zu beachten: `npx expo prebuild` löscht `android/app/build`, jeder Prebuild kostet also einen Neubau — dank Gradle-Build-Cache etwa drei Minuten statt sieben.
- **Vorkompilierte native Bibliotheken von Expo**: `[expo-modules-core] Ignoring prebuilt libs: built for RN 0.88.1, installed RN 0.88.2 - building from source` bedeutet, dass Expo noch keine vorkompilierten Binaries für den genauen React-Native-Patchstand hat, sodass expo-modules-core aus dem Quellcode gebaut wird. `react-native` nicht herabstufen; nach Upgrades mit `npx expo install --check` erneut prüfen.
- **Unlesbare javac-/Gradle-Ausgabe**: Auf einer GBK-Konsole können Compilermeldungen wie Mojibake aussehen. `plugins/with-gradle-performance.js` übergibt der Gradle-JVM bereits `-Dfile.encoding=UTF-8`; bleibt die Ausgabe unlesbar, aus einer `chcp 65001`-Konsole bauen oder `JAVA_TOOL_OPTIONS=-Dfile.encoding=UTF-8` setzen.
- **Nur die benötigte ABI bauen**: `ORG_GRADLE_PROJECT_reactNativeArchitectures=arm64-v8a npx expo run:android` ist deutlich schneller.
- **adb-Installation auf Xiaomi-Geräten**: Bei `INSTALL_FAILED_USER_RESTRICTED` zeigt das Smartphone einen USB-Installationsdialog — auf dem Gerät „Installation fortsetzen“ antippen und `adb install -r` erneut ausführen.
- **Kabelloses adb mit Metro**: `adb reverse tcp:8081 tcp:8081`.
- **SDK nach prebuild nicht gefunden**: `npx expo prebuild` kann das gesamte `android/`-Verzeichnis neu erzeugen und dabei `android/local.properties` löschen, danach meldet Gradle `SDK location not found`. Mit gesetzter Umgebungsvariable `ANDROID_HOME` wird diese Datei nicht mehr benötigt.
