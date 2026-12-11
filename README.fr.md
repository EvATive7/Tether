# Tether

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | **Français** | [Deutsch](README.de.md) | [Español](README.es.md)

Discutez avec les agents de votre ordinateur depuis votre téléphone. Le téléphone rejoint le daemon Paseo de l’ordinateur via le relais [Paseo](https://paseo.sh) ; chaque conversation correspond à un agent sur cet ordinateur (Claude Code / Codex / Pi), qui lit et écrit des fichiers et exécute des commandes dans l’espace de travail choisi.

L’expérience prend l’application mobile Claude comme référence : fluide, rapide, une typographie confortable.

## État

**Phase d’intégration Paseo** : l’appairage réel, la connexion à plusieurs ordinateurs, la synchronisation des répertoires et des chronologies, le cache SQLite, l’envoi et la réexpédition des messages, la gestion des autorisations, l’annulation, l’envoi de pièces jointes et la configuration des modèles sont en place. Les tests E2E sur un appareil ou émulateur Android avec un vrai daemon restent à faire.

L’application est disponible en 8 langues : anglais, chinois simplifié, chinois traditionnel, japonais, coréen, espagnol, français et allemand.

## Points de conception

- Travailler dans **un espace de travail sur un seul ordinateur** à la fois ; basculez depuis la barre supérieure ou le haut de la barre latérale. Les ordinateurs s’appairent depuis l’écran des réglages en scannant un QR code.
- Une conversation = un agent. Le provider est verrouillé dès qu’une conversation démarre ; seuls le modèle, l’intensité de réflexion et le mode d’autorisation peuvent changer.
- Seules les conversations lancées depuis cette application ou depuis Paseo au premier plan sont affichées ; les sous-agents et les agents d’arrière-plan restent masqués.
- Pièces jointes : images et fichiers (envoyés d’abord vers l’ordinateur, puis transmis avec le message).

## Correspondance du protocole

| Fonction | Protocole (`@getpaseo/protocol`) |
|---|---|
| Appairage | QR code / `ConnectionOfferV2` dans `#offer=` : `serverId`, `daemonPublicKeyB64`, `relay.endpoint` |
| Envoi de message | `send_agent_message` (`images` en base64, `attachments` contient `uploaded_file`) |
| Envoi de fichier | `file.upload.request` |
| Modèle / réflexion / mode | `set_agent_model_request` / `set_agent_thinking_request` / `set_agent_mode_request` |
| Interruption | `cancel_agent_request` |
| Envoi pendant l’exécution | `activeTurnBehavior` : `interrupt` / `steer` / `queue` |
| Conversation affichée | `client_heartbeat` (`deviceType: "mobile"`) |

## Arborescence

```
src/app/      routes : accueil (tiroir + chat), réglages, scan, visionneuse d’images
src/i18n/     configuration i18next, résolution de langue, JSON des langues (l’anglais fait foi)
src/shell/    tiroir, coque de l’écran de chat, bascule ordinateur / espace de travail
src/chat/     liste des messages, lignes de message, Markdown, zone de saisie, feuilles pièces jointes et modèle
src/ui/       composants communs : retour au toucher, feuille inférieure, toast, haptique
src/store/    état zustand
src/paseo/    appairage, pool de connexions sécurisées, adaptateurs de protocole, runtime et cache SQLite
src/theme/    couleurs, échelle typographique, rayons, paramètres de ressort
```

## Développement

```bash
npm install
npx expo run:android      # premier lancement, ou après un changement de dépendance native
npx expo start --dev-client
npx tsc --noEmit && npx expo lint
```

`expo run:android` installe la variante debug « Tether Debug » (`com.evative7.tether.debug`), qui peut cohabiter avec la version release sur le même téléphone.

## Publication

Pousser un tag annoté `v*` publie une version : GitHub Actions déduit le numéro de version du tag, exécute la vérification des types, le lint et les tests, construit un APK release signé (arm64-v8a uniquement) et l’attache à la GitHub Release. Le numéro de version ne s’écrit jamais à la main ; voir [AGENTS.md](AGENTS.md#version-management).

Secrets requis dans le dépôt : `KEYSTORE_BASE64` (keystore de release en base64), `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`.

### Pièges

- **Chemins longs sous Windows** : les chemins des fichiers intermédiaires C++ de gesture-handler dépassent 260 caractères et ninja signale `Filename longer than 260 characters`. `plugins/with-short-object-paths.js` passe `-DCMAKE_OBJECT_PATH_MAX=80` à CMake pour que les noms de fichiers intermédiaires trop longs basculent vers des noms courts hachés (Ninja compare uniquement le nom du fichier intermédiaire à cette valeur ; 200 ne fonctionne pas). N’utilisez pas `subst` pour mapper une lettre de lecteur courte : si le projet est à la racine du lecteur, l’autolinking d’Expo ne trouve pas `package.json`, et le mapper au niveau supérieur entre en conflit avec les chemins d’origine du cache Gradle.
- **Ne compiler que l’ABI nécessaire** : `ORG_GRADLE_PROJECT_reactNativeArchitectures=arm64-v8a npx expo run:android` est bien plus rapide.
- **Installation adb sur un téléphone Xiaomi** : quand `INSTALL_FAILED_USER_RESTRICTED` apparaît, le téléphone affiche une boîte de confirmation d’installation USB — appuyez sur « Continuer l’installation » sur le téléphone puis relancez `adb install -r`.
- **adb sans fil avec Metro** : `adb reverse tcp:8081 tcp:8081`.
- **SDK introuvable après prebuild** : `npx expo prebuild` peut régénérer tout le dossier `android/` et supprimer `android/local.properties` au passage, après quoi Gradle signale `SDK location not found`. Définir la variable d’environnement `ANDROID_HOME` rend ce fichier inutile.
