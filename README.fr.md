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
- Ce qui est envoyé pendant que l’agent travaille suit un réglage : mise en file après le tour (par défaut), guidage du tour en cours, ou interruption pour repartir de zéro. Les messages en file peuvent être modifiés ou supprimés.
- Le compositeur propose les commandes slash de la session et affiche l’utilisation du contexte ; la feuille des modèles et les réglages affichent l’utilisation du forfait du provider.
- Un bouton dossier dans l’en-tête de la conversation parcourt l’espace de travail en lecture seule ; texte, Markdown et images s’affichent dans l’application, et tout fichier peut être téléchargé via la feuille de partage.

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

Prérequis : Node.js, le SDK Android (avec `ANDROID_HOME` défini) et un téléphone avec le débogage USB activé, ou un émulateur.

```bash
npm install                  # installer les dépendances
npx expo run:android --device --app-id com.evative7.tether.debug   # compiler et installer la variante debug (premier lancement / changement natif)
npx expo start --dev-client  # au quotidien : lancer Metro pour la build debug installée
npx tsc --noEmit && npx expo lint && npm test   # avant de committer
```

`expo run:android` installe la variante debug « Tether Debug » (`com.evative7.tether.debug`), qui peut cohabiter avec la version release sur le même téléphone. `--app-id` permet à la CLI de la lancer sous son nom de paquet suffixé `.debug`.

**Ajouter une dépendance** : utilisez toujours `npx expo install <paquet>`, jamais `npm install <paquet>` — la version choisie correspond au SDK Expo. `npx expo install --check` détecte les versions incompatibles et `--fix` les corrige. Un paquet contenant du code natif (y compris `expo-dev-client` lui-même) demande ensuite un `expo run:android`.

**Au quotidien** : les changements purement JS ne demandent aucune recompilation native. Installez la variante debug une fois, puis lancez `npx expo start --dev-client`. Le terminal affiche la progression du bundling et les logs de l'app, et accepte ces touches :

- `j` ouvre React Native DevTools (console, points d'arrêt, réseau, composants React)
- `r` recharge l'app
- `m` ouvre le menu de développement sur le téléphone (secouer le téléphone marche aussi)
- `--clear` sur la ligne de commande démarre avec un cache Metro vide

Téléphone branché en USB, lancez `adb reverse tcp:8081 tcp:8081` pour que l'app atteigne Metro sur l'ordinateur (à refaire après avoir rebranché le téléphone).

Ne relancez `expo run:android` que si les dépendances natives ou les config plugins (`app.json`) changent. Les builds release sont lentes par nature — R8, réduction des ressources et PNG crunch — utilisez donc la variante debug pendant le développement.

**Port 8081 occupé** : quand Metro affiche `Port 8081 is being used by another process`, un ancien Metro tourne encore. Arrêtez-le plutôt que de changer de port, car `adb reverse` et le dev client attendent 8081 :

```powershell
Get-NetTCPConnection -LocalPort 8081 -State Listen | ForEach-Object { taskkill /PID $_.OwningProcess /T /F }
```

## Publication

Pousser un tag annoté `v*` publie une version : GitHub Actions déduit le numéro de version du tag, exécute la vérification des types, le lint et les tests, construit un APK release signé (arm64-v8a uniquement) et l’attache à la GitHub Release. Le numéro de version ne s’écrit jamais à la main ; voir [AGENTS.md](AGENTS.md#version-management).

Secrets requis dans le dépôt : `KEYSTORE_BASE64` (keystore de release en base64), `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`.

### Pièges

- **Chemins longs sous Windows** : les chemins des fichiers intermédiaires C++ de gesture-handler dépassent 260 caractères et ninja signale `Filename longer than 260 characters`. `plugins/with-short-object-paths.js` déplace le répertoire de staging C++ de chaque module natif vers un chemin court et stable `~/.tcxx/<hash>` — hors de `%TEMP%`, donc l’Assistant de stockage et le Nettoyage de disque ne peuvent pas le supprimer et forcer une recompilation native complète. `TETHER_CXX_DIR` permet de placer ce répertoire parent ailleurs. `-DCMAKE_OBJECT_PATH_MAX` ne sert à rien (CMake ignore les valeurs inférieures à 128) : le build ne le passe plus. N’utilisez pas non plus `subst` pour mapper une lettre de lecteur courte : si le projet est à la racine du lecteur, l’autolinking d’Expo ne trouve pas `package.json`, et le mapper au niveau supérieur entre en conflit avec les chemins d’origine du cache Gradle.Les chemins d’objets contiennent encore le chemin du projet : gardez le checkout à un emplacement peu profond, sinon la limite reste atteignable.
- **Builds lentes sous Windows** : Microsoft Defender analyse chaque fichier écrit par Gradle, CMake et Metro. Exclure les répertoires de build est le gain le plus important — exécutez ceci une fois dans un PowerShell administrateur :

  ```powershell
  Add-MpPreference -ExclusionPath (Get-Location)
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.gradle"
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.tcxx"
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.paseo\worktrees"
  Add-MpPreference -ExclusionPath (Join-Path (Get-Location) '.metro-cache')
  ```

  `plugins/with-gradle-performance.js` donne plus de mémoire à Gradle, active le cache de build et la sortie UTF-8, et `metro.config.js` garde le cache Metro dans `<projet>/.metro-cache` au lieu de `%TEMP%`. Les builds release rebundlent quand même le JavaScript à chaque fois : la tâche Gradle de React Native passe `--reset-cache` (environ 100 s ici), alors qu’un cache chaud ramène `expo start` et `expo export` à quelques secondes.À noter que `npx expo prebuild` supprime `android/app/build` : chaque prebuild impose donc une reconstruction — le cache de build Gradle la ramène à environ trois minutes au lieu de sept.
- **Bibliothèques natives précompilées d’Expo** : `[expo-modules-core] Ignoring prebuilt libs: built for RN 0.88.1, installed RN 0.88.2 - building from source` signifie qu’Expo n’a pas encore de binaires précompilés pour le correctif exact de React Native utilisé, donc expo-modules-core est compilé depuis les sources. Ne rétrogradez pas `react-native` ; revérifiez après mise à jour avec `npx expo install --check`.
- **Sortie javac/Gradle illisible** : sur une console GBK, les messages du compilateur peuvent être illisibles. `plugins/with-gradle-performance.js` passe déjà `-Dfile.encoding=UTF-8` à la JVM Gradle ; si le problème persiste, buildez depuis une console `chcp 65001` ou définissez `JAVA_TOOL_OPTIONS=-Dfile.encoding=UTF-8`.
- **Ne compiler que l’ABI nécessaire** : `ORG_GRADLE_PROJECT_reactNativeArchitectures=arm64-v8a npx expo run:android` est bien plus rapide.
- **Installation adb sur un téléphone Xiaomi** : quand `INSTALL_FAILED_USER_RESTRICTED` apparaît, le téléphone affiche une boîte de confirmation d’installation USB — appuyez sur « Continuer l’installation » sur le téléphone puis relancez `adb install -r`.
- **adb sans fil avec Metro** : `adb reverse tcp:8081 tcp:8081`.
- **SDK introuvable après prebuild** : `npx expo prebuild` peut régénérer tout le dossier `android/` et supprimer `android/local.properties` au passage, après quoi Gradle signale `SDK location not found`. Définir la variable d’environnement `ANDROID_HOME` rend ce fichier inutile.
