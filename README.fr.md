<div align="center">

<img src="assets/brand/tether-knot.svg" width="104" alt="Logo de Tether">

# Tether

**Une app mobile pour Paseo, vraiment agréable à utiliser.**

Discutez depuis votre téléphone avec les agents de code de votre ordinateur — n’importe quel agent que Paseo sait faire tourner.

[![Release](https://img.shields.io/github/v/release/EvATive7/Tether?style=flat-square&color=2F7A68)](https://github.com/EvATive7/Tether/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/EvATive7/Tether/release.yml?style=flat-square&label=build)](https://github.com/EvATive7/Tether/actions/workflows/release.yml)
[![Platform](https://img.shields.io/badge/platform-Android-2F7A68?style=flat-square)](https://github.com/EvATive7/Tether/releases/latest)
[![License](https://img.shields.io/github/license/EvATive7/Tether?style=flat-square&color=555)](LICENSE)

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · **Français** · [Deutsch](README.de.md) · [Español](README.es.md)

<br>

<img src="docs/screenshots/showcase.png" alt="Tether : une conversation, le panneau du modèle, l’explorateur de fichiers et le mode sombre">

</div>

<br>

## Qu’est-ce que Tether ?

[Paseo](https://paseo.sh) fait tourner des agents de code sur votre ordinateur — Claude Code, Codex, Gemini, Pi et tout autre provider qu’il prend en charge — et vous permet de les joindre de partout. Il s’occupe très bien des parties difficiles : exécuter les agents, gérer les espaces de travail et relier votre téléphone par un relais chiffré de bout en bout.

Son application mobile, en revanche, est pénible à utiliser sur un téléphone. **Tether est une autre interface pour le même Paseo :** rien ne change sur l’ordinateur, et votre téléphone reçoit une application pensée uniquement pour lui — défilement fluide, typographie confortable, panneaux et gestes, et une conversation qui se lit comme une conversation.

Rien d’autre à installer sur l’ordinateur que Paseo : Tether s’appaire avec votre daemon existant et voit les mêmes agents.

## Fonctionnalités

<table>
<tr>
<td width="50%" valign="top">

### 💬 Une vraie conversation, pas un terminal
Markdown, tableaux et blocs de code s’affichent correctement. Les appels d’outils et la réflexion se replient en une ligne que l’on peut déplier. Copiez une réponse entière ou sélectionnez-en une partie.

### 🧠 Modèle, réflexion et permissions
Changez de modèle, de niveau de réflexion et de mode de permission en cours de conversation ; c’est pris en compte dès le message suivant. Approuvez ou refusez l’utilisation d’un outil directement dans la conversation.

### 📎 Pièces jointes
Envoyez des photos, des prises de vue et des fichiers. Les fichiers sont d’abord envoyés sur votre ordinateur, pour que l’agent les lise comme n’importe quel autre fichier.

</td>
<td width="50%" valign="top">

### ⏩ Continuez à parler pendant qu’il travaille
Choisissez ce qui se passe quand vous envoyez un message pendant un tour : le mettre en **File** pour plus tard, l’**Intercaler** dans le tour en cours, ou **Interrompre** et recommencer. Les messages en file peuvent être modifiés ou supprimés.

### 📂 Parcourez l’espace de travail
Ouvrez les fichiers de l’espace de travail en lecture seule. Texte, Markdown et images s’affichent dans l’application ; tout peut être téléchargé sur le téléphone.

### 📊 L’utilisation du forfait en un coup d’œil
Les limites de chaque provider et leurs dates de réinitialisation, sur un écran dédié et en haut du panneau du modèle. Affichage en pourcentage utilisé ou restant.

</td>
</tr>
</table>

**Et aussi :** suivez le travail délégué dans le panneau des sous-agents · touchez les liens locaux vers des fichiers et images pour les prévisualiser, et affichez les images distantes dans la conversation · appuyez à nouveau sur Retour en moins de deux secondes pour quitter sur Android · plusieurs ordinateurs et espaces de travail · commandes slash de la session de l’agent · recherche et archivage des conversations · thèmes clair et sombre · retour haptique · 8 langues (English, 简体中文, 繁體中文, 日本語, 한국어, Français, Deutsch, Español).

## Captures d’écran

<div align="center">
<table>
<tr>
<td align="center"><img src="docs/screenshots/chat-light.png" width="250" alt="Une conversation"><br><sub>Des réponses lisibles, des appels d’outils repliés</sub></td>
<td align="center"><img src="docs/screenshots/model-sheet.png" width="250" alt="Panneau du modèle"><br><sub>Modèle, réflexion et utilisation du forfait</sub></td>
<td align="center"><img src="docs/screenshots/files.png" width="250" alt="Explorateur de fichiers"><br><sub>Parcourir l’espace de travail</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/screenshots/chat-dark.png" width="250" alt="Mode sombre"><br><sub>Mode sombre</sub></td>
<td align="center" colspan="2"><img src="docs/screenshots/plan-usage.png" width="340" alt="Utilisation du forfait"><br><sub>L’utilisation du forfait, en utilisé ou restant</sub></td>
</tr>
</table>
</div>

<sub>Captures prises avec l’interface en anglais.</sub>

## Pour commencer

1. **Sur votre ordinateur**, installez [Paseo](https://paseo.sh) et configurez n’importe quel provider d’agent qu’il prend en charge.
2. **Sur votre téléphone**, téléchargez le dernier `app-release.apk` depuis les [Releases](https://github.com/EvATive7/Tether/releases/latest) et installez-le.
3. **Appairez-les.** Dans Tether, ouvrez **Réglages → Ajouter un ordinateur par QR code** et scannez le code d’appairage de Paseo, ou lancez `paseo daemon pair` sur l’ordinateur et utilisez **Saisir un lien d’appairage**.
4. Choisissez un espace de travail et dites bonjour. 👋

> [!NOTE]
> Tether n’existe pour l’instant que sur Android. Les clés d’appairage sont conservées dans le stockage sécurisé du téléphone, et tous les échanges entre le téléphone et l’ordinateur sont chiffrés de bout en bout par le relais Paseo.

## Comment ça marche

```mermaid
flowchart LR
    phone["📱 Tether<br/><sub>votre téléphone</sub>"]
    relay["🔒 Relais Paseo<br/><sub>chiffré de bout en bout</sub>"]
    daemon["🖥️ Daemon Paseo<br/><sub>votre ordinateur</sub>"]
    agents["N’importe quel agent Paseo<br/><sub>Claude Code · Codex · Gemini · Pi · …</sub>"]
    phone <--> relay <--> daemon --> agents
```

- **Une conversation = un agent** sur cet ordinateur, qui travaille dans l’espace de travail choisi. Le provider est fixé dès le début de la conversation ; le modèle, le niveau de réflexion et le mode de permission restent modifiables.
- **Vous travaillez sur un ordinateur et un espace de travail à la fois.** Changez-les depuis la barre du haut ou le haut de la liste des conversations.
- **Seules les conversations que vous avez lancées** — depuis Tether ou l’application Paseo — sont listées. Les sous-agents et agents d’arrière-plan restent discrets.

## FAQ

<details>
<summary><b>Tether est-il l’application officielle de Paseo ?</b></summary>

Non. Tether est un client indépendant qui dialogue avec Paseo via son protocole public. Paseo fait tourner vos agents ; Tether est simplement une façon plus agréable de leur parler depuis un téléphone. Vous pouvez continuer à utiliser les applications de Paseo en parallèle.
</details>

<details>
<summary><b>Avec quels agents fonctionne-t-il ?</b></summary>

Tous ceux que fait tourner votre daemon Paseo. Tether affiche les providers, modèles, niveaux de réflexion et modes de permission que le daemon annonce : un provider ajouté à Paseo apparaît dans Tether sans mise à jour de l’application.
</details>

<details>
<summary><b>Mon code quitte-t-il mon ordinateur ?</b></summary>

Seulement ce que l’agent envoie à son propre provider, exactement comme quand vous l’utilisez à votre bureau. Le relais ne fait que transmettre du trafic chiffré entre le téléphone et le daemon ; Tether n’a pas de serveur à lui.
</details>

<details>
<summary><b>Puis-je connecter plusieurs ordinateurs ?</b></summary>

Oui. Ajoutez-en autant que vous voulez dans **Réglages → Ordinateurs**, donnez-leur un nom et choisissez un espace de travail par défaut pour chacun.
</details>

<details>
<summary><b>Que se passe-t-il si je ferme l’application pendant que l’agent travaille ?</b></summary>

Rien : l’agent continue sur votre ordinateur. Rouvrez Tether et la conversation se met à jour.
</details>

<details>
<summary><b>Existe-t-il une version iOS ?</b></summary>

Pas encore. L’application est construite avec Expo et React Native, donc une version iOS est possible, mais seule la version Android est publiée aujourd’hui.
</details>

## Développement

Tether est une application Expo / React Native écrite en TypeScript. Compilation, exécution, correspondance avec le protocole, publication et pièges connus sont décrits dans **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)** (en anglais).

```bash
npm install
npx expo run:android --device --app-id com.evative7.tether.debug   # premier lancement / changements natifs
npx expo start --dev-client                                         # au quotidien
npx tsc --noEmit && npx expo lint && npm test                       # avant de committer
```

## Licence

[MIT](LICENSE)
