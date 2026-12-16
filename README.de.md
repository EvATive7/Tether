<div align="center">

<img src="assets/brand/tether-knot.svg" width="104" alt="Tether-Logo">

# Tether

**Eine Paseo-App fürs Handy, die Spaß macht.**

Chatte vom Handy aus mit den Coding-Agents auf deinem Computer – mit jedem Agent, den Paseo ausführen kann.

[![Release](https://img.shields.io/github/v/release/EvATive7/Tether?style=flat-square&color=2F7A68)](https://github.com/EvATive7/Tether/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/EvATive7/Tether/release.yml?style=flat-square&label=build)](https://github.com/EvATive7/Tether/actions/workflows/release.yml)
[![Platform](https://img.shields.io/badge/platform-Android-2F7A68?style=flat-square)](https://github.com/EvATive7/Tether/releases/latest)
[![License](https://img.shields.io/github/license/EvATive7/Tether?style=flat-square&color=555)](LICENSE)

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · **Deutsch** · [Español](README.es.md)

<br>

<img src="docs/screenshots/showcase.png" alt="Tether: eine Unterhaltung, das Modellmenü, der Dateibrowser und der dunkle Modus">

</div>

<br>

## Was ist Tether?

[Paseo](https://paseo.sh) führt Coding-Agents auf deinem Computer aus – Claude Code, Codex, Gemini, Pi und jeden anderen unterstützten Provider – und macht sie von überall erreichbar. Die schwierigen Teile erledigt es gut: die Agents ausführen, Workspaces verwalten und dein Handy über ein Ende-zu-Ende-verschlüsseltes Relay verbinden.

Die eigene Handy-App ist auf dem Smartphone allerdings mühsam zu bedienen. **Tether ist ein anderes Frontend für dasselbe Paseo:** Auf dem Computer bleibt alles, wie es ist, und dein Handy bekommt eine App, die nur fürs Handy gestaltet ist – flüssiges Scrollen, angenehme Typografie, Sheets und Gesten und ein Chat, der sich wie ein Chat liest.

Außer Paseo musst du auf dem Computer nichts installieren: Tether koppelt sich mit deinem bestehenden Daemon und sieht dieselben Agents.

## Funktionen

<table>
<tr>
<td width="50%" valign="top">

### 💬 Ein echter Chat, kein Terminal
Markdown, Tabellen und Codeblöcke werden sauber dargestellt. Tool-Aufrufe und Denkschritte klappen sich zu einer Zeile zusammen, die du aufklappen kannst. Kopiere eine ganze Antwort oder markiere einen Teil davon.

### 🧠 Modell, Denken und Berechtigungen
Wechsle Modell, Denkstufe und Berechtigungsmodus mitten in der Unterhaltung; die Änderung gilt ab der nächsten Nachricht. Tool-Nutzung erlaubst oder verweigerst du direkt im Chat.

### 📎 Anhänge
Sende Fotos, Kameraaufnahmen und Dateien. Dateien werden zuerst auf deinen Computer hochgeladen, damit der Agent sie wie jede andere Datei lesen kann.

</td>
<td width="50%" valign="top">

### ⏩ Weiterreden, während er arbeitet
Lege fest, was mit Nachrichten während einer laufenden Runde passiert: in die **Warteschlange** für danach, in die laufende Runde **Einreihen** oder **Abbrechen** und neu beginnen. Wartende Nachrichten lassen sich bearbeiten oder löschen.

### 📂 Den Workspace durchsuchen
Öffne die Dateien des Workspaces schreibgeschützt. Text, Markdown und Bilder werden in der App angezeigt; jede Datei lässt sich aufs Handy laden.

### 📊 Kontingent auf einen Blick
Die Limits jedes Providers und wann sie zurückgesetzt werden – auf einem eigenen Bildschirm und oben im Modellmenü. Wahlweise als genutzt oder übrig.

</td>
</tr>
</table>

**Außerdem:** verfolge delegierte Arbeit im Subagent-Panel · tippe auf lokale Datei- und Bildlinks, um sie in der Vorschau zu öffnen; entfernte Bilder erscheinen direkt im Chat · drücke unter Android innerhalb von zwei Sekunden erneut auf Zurück, um die App zu beenden · mehrere Computer und Workspaces · Slash-Befehle aus der Agent-Sitzung · Suchen und Archivieren von Unterhaltungen · helles und dunkles Design · haptisches Feedback · 8 Sprachen (English, 简体中文, 繁體中文, 日本語, 한국어, Français, Deutsch, Español).

## Screenshots

<div align="center">
<table>
<tr>
<td align="center"><img src="docs/screenshots/chat-light.png" width="250" alt="Eine Unterhaltung"><br><sub>Gut lesbare Antworten, eingeklappte Tool-Aufrufe</sub></td>
<td align="center"><img src="docs/screenshots/model-sheet.png" width="250" alt="Modellmenü"><br><sub>Modell, Denkstufe und Kontingent</sub></td>
<td align="center"><img src="docs/screenshots/files.png" width="250" alt="Dateibrowser"><br><sub>Den Workspace durchsuchen</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/screenshots/chat-dark.png" width="250" alt="Dunkler Modus"><br><sub>Dunkler Modus</sub></td>
<td align="center" colspan="2"><img src="docs/screenshots/plan-usage.png" width="340" alt="Kontingent"><br><sub>Kontingent als genutzt oder übrig</sub></td>
</tr>
</table>
</div>

<sub>Screenshots mit englischer Oberfläche.</sub>

## Loslegen

1. **Auf dem Computer** [Paseo](https://paseo.sh) installieren und einen beliebigen unterstützten Agent-Provider einrichten.
2. **Auf dem Handy** die neueste `app-release.apk` von den [Releases](https://github.com/EvATive7/Tether/releases/latest) herunterladen und installieren.
3. **Koppeln.** Öffne in Tether **Einstellungen → Computer per QR-Code hinzufügen** und scanne den Kopplungscode aus Paseo, oder führe `paseo daemon pair` auf dem Computer aus und nutze **Kopplungslink eingeben**.
4. Wähle einen Workspace und sag Hallo. 👋

> [!NOTE]
> Tether gibt es vorerst nur für Android. Die Kopplungsschlüssel liegen im sicheren Speicher des Handys, und die gesamte Kommunikation zwischen Handy und Computer ist durch das Paseo-Relay Ende-zu-Ende verschlüsselt.

## So funktioniert’s

```mermaid
flowchart LR
    phone["📱 Tether<br/><sub>dein Handy</sub>"]
    relay["🔒 Paseo-Relay<br/><sub>Ende-zu-Ende verschlüsselt</sub>"]
    daemon["🖥️ Paseo-Daemon<br/><sub>dein Computer</sub>"]
    agents["Jeder Paseo-Agent<br/><sub>Claude Code · Codex · Gemini · Pi · …</sub>"]
    phone <--> relay <--> daemon --> agents
```

- **Eine Unterhaltung = ein Agent** auf diesem Computer, der im gewählten Workspace arbeitet. Der Provider steht fest, sobald die Unterhaltung beginnt; Modell, Denkstufe und Berechtigungsmodus lassen sich weiterhin ändern.
- **Du arbeitest jeweils in einem Computer und einem Workspace.** Gewechselt wird über die obere Leiste oder oben in der Unterhaltungsliste.
- **Nur Unterhaltungen, die du gestartet hast** – in Tether oder der Paseo-App – werden aufgelistet. Sub-Agents und Hintergrund-Agents bleiben außen vor.

## FAQ

<details>
<summary><b>Ist Tether die offizielle Paseo-App?</b></summary>

Nein. Tether ist ein unabhängiger Client, der über Paseos öffentliches Protokoll kommuniziert. Paseo führt deine Agents aus; Tether ist einfach ein angenehmerer Weg, vom Handy aus mit ihnen zu sprechen. Paseos eigene Apps kannst du parallel weiter nutzen.
</details>

<details>
<summary><b>Mit welchen Agents funktioniert es?</b></summary>

Mit allem, was dein Paseo-Daemon ausführt. Tether zeigt die Provider, Modelle, Denkstufen und Berechtigungsmodi an, die der Daemon meldet – ein neuer Provider in Paseo erscheint in Tether ohne App-Update.
</details>

<details>
<summary><b>Verlässt mein Code den Computer?</b></summary>

Nur das, was der Agent an seinen eigenen Provider schickt – genau wie am Schreibtisch. Das Relay leitet nur verschlüsselten Verkehr zwischen Handy und Daemon weiter; Tether hat keinen eigenen Server.
</details>

<details>
<summary><b>Kann ich mehrere Computer verbinden?</b></summary>

Ja. Füge unter **Einstellungen → Computer** so viele hinzu, wie du möchtest, benenne sie und lege für jeden einen Standard-Workspace fest.
</details>

<details>
<summary><b>Was passiert, wenn ich die App schließe, während der Agent arbeitet?</b></summary>

Nichts – der Agent läuft auf deinem Computer weiter. Öffne Tether wieder, und die Unterhaltung holt auf.
</details>

<details>
<summary><b>Gibt es eine iOS-Version?</b></summary>

Noch nicht. Die App ist mit Expo und React Native gebaut, eine iOS-Version ist also möglich, veröffentlicht wird aber derzeit nur Android.
</details>

## Entwicklung

Tether ist eine Expo-/React-Native-App in TypeScript. Bauen, Ausführen, Protokoll-Zuordnung, Releases und bekannte Stolperfallen stehen in **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)** (auf Englisch).

```bash
npm install
npx expo run:android --device --app-id com.evative7.tether.debug   # erster Start / native Änderungen
npx expo start --dev-client                                         # im Alltag
npx tsc --noEmit && npx expo lint && npm test                       # vor dem Commit
```

## Lizenz

[MIT](LICENSE)
