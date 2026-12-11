# Tether

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | **Español**

Habla con los agentes de tu propio ordenador desde el móvil. El móvil llega al daemon de Paseo del ordenador a través del relé de [Paseo](https://paseo.sh); cada conversación corresponde a un agente en ese ordenador (Claude Code / Codex / Pi), que lee y escribe archivos y ejecuta comandos en el espacio de trabajo elegido.

La experiencia toma como referencia la app móvil de Claude: fluida, rápida y con una tipografía cómoda.

## Estado

**Fase de integración con Paseo**: el emparejamiento real, la conexión con varios ordenadores, la sincronización de directorios y cronologías, la caché SQLite, el envío y reenvío de mensajes, la gestión de permisos, la cancelación, la subida de adjuntos y la configuración de modelos ya están integrados. Queda pendiente la prueba E2E con un daemon real en un dispositivo o emulador Android.

La app está disponible en 8 idiomas: inglés, chino simplificado, chino tradicional, japonés, coreano, español, francés y alemán.

## Puntos de diseño

- Se trabaja en **un espacio de trabajo de un solo ordenador** a la vez; se cambia desde la barra superior o la parte superior de la barra lateral. Los ordenadores se emparejan desde la pantalla de ajustes escaneando un código QR.
- Una conversación = un agente. El provider queda fijado al empezar la conversación; solo se pueden cambiar el modelo, la intensidad de razonamiento y el modo de permisos.
- Solo se muestran las conversaciones iniciadas desde esta app o desde Paseo en primer plano; los subagentes y los agentes en segundo plano quedan ocultos.
- Adjuntos: imágenes y archivos (primero se suben al ordenador y luego se envían con el mensaje).

## Correspondencia del protocolo

| Función | Protocolo (`@getpaseo/protocol`) |
|---|---|
| Emparejamiento | Código QR / `ConnectionOfferV2` en `#offer=` : `serverId`, `daemonPublicKeyB64`, `relay.endpoint` |
| Enviar mensaje | `send_agent_message` (`images` en base64, `attachments` contiene `uploaded_file`) |
| Subir archivo | `file.upload.request` |
| Modelo / razonamiento / modo | `set_agent_model_request` / `set_agent_thinking_request` / `set_agent_mode_request` |
| Interrumpir | `cancel_agent_request` |
| Enviar mientras se ejecuta | `activeTurnBehavior`: `interrupt` / `steer` / `queue` |
| Conversación abierta | `client_heartbeat` (`deviceType: "mobile"`) |

## Estructura

```
src/app/      rutas: inicio (cajón + chat), ajustes, escaneo, visor de imágenes
src/i18n/     configuración de i18next, resolución de idioma, JSON por idioma (el inglés es la fuente)
src/shell/    cajón, contenedor de la pantalla de chat, cambio de ordenador y espacio de trabajo
src/chat/     lista de mensajes, filas de mensaje, Markdown, campo de texto, hojas de adjuntos y de modelo
src/ui/       componentes comunes: respuesta al pulsar, hoja inferior, aviso, vibración
src/store/    estado con zustand
src/paseo/    emparejamiento, grupo de conexiones seguras, adaptadores de protocolo, runtime y caché SQLite
src/theme/    colores, escala tipográfica, radios, parámetros de muelle
```

## Desarrollo

```bash
npm install
npx expo run:android      # primera vez o tras cambiar dependencias nativas
npx expo start --dev-client
npx tsc --noEmit && npx expo lint
```

`expo run:android` instala la variante debug «Tether Debug» (`com.evative7.tether.debug`), que puede convivir con la versión release en el mismo móvil.

Los cambios solo de JS no necesitan recompilar lo nativo: instala una vez la variante debug y luego itera con `npx expo start --dev-client` y recarga. Solo hay que repetir `expo run:android` cuando cambian dependencias nativas o config plugins (`app.json`). Las builds release son más lentas por diseño —R8, reducción de recursos y PNG crunch—, así que usa la variante debug mientras iteras.

## Publicación

Al subir una etiqueta anotada `v*` se publica una versión: GitHub Actions deduce el número de versión de la etiqueta, ejecuta la comprobación de tipos, el lint y las pruebas, compila un APK release firmado (solo arm64-v8a) y lo adjunta a la GitHub Release. El número de versión nunca se escribe a mano; consulta [AGENTS.md](AGENTS.md#version-management).

Secrets necesarios en el repositorio: `KEYSTORE_BASE64` (keystore de release en base64), `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`.

### Problemas conocidos

- **Rutas largas en Windows**: las rutas de los archivos intermedios de C++ de gesture-handler superan los 260 caracteres y ninja informa `Filename longer than 260 characters`. `plugins/with-short-object-paths.js` mueve el directorio de staging de C++ de cada módulo nativo a una ruta corta y estable `~/.tcxx/<hash>` —fuera de `%TEMP%`, así que el Sensor de almacenamiento y la Limpieza de disco no pueden borrarlo y forzar una recompilación nativa completa—. `TETHER_CXX_DIR` permite mover ese directorio padre. `-DCMAKE_OBJECT_PATH_MAX` no sirve (CMake ignora los valores menores que 128), así que la build ya no lo pasa. Tampoco uses `subst` para asignar una letra de unidad corta: si el proyecto está en la raíz de la unidad, el autolinking de Expo no encuentra `package.json`, y asignarlo al nivel superior choca con las rutas originales de la caché de Gradle.Las rutas de objetos siguen incluyendo la ruta del proyecto, así que mantén el checkout en una ruta no demasiado profunda; con un worktree profundo aún se puede alcanzar el límite.
- **Builds lentas en Windows**: Microsoft Defender analiza cada archivo que escriben Gradle, CMake y Metro. Excluir los directorios de build es la mayor ganancia — ejecuta esto una vez en un PowerShell de administrador:

  ```powershell
  Add-MpPreference -ExclusionPath (Get-Location)
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.gradle"
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.tcxx"
  Add-MpPreference -ExclusionPath "$env:USERPROFILE\.paseo\worktrees"
  Add-MpPreference -ExclusionPath (Join-Path (Get-Location) '.metro-cache')
  ```

  `plugins/with-gradle-performance.js` da más memoria a Gradle, activa la caché de build y la salida UTF-8, y `metro.config.js` mantiene la caché de Metro en `<proyecto>/.metro-cache` en lugar de `%TEMP%`. Las builds release siguen regenerando el JavaScript cada vez: la tarea Gradle de React Native pasa `--reset-cache` (unos 100 s aquí), mientras que con la caché caliente `expo start` y `expo export` tardan segundos.Ten en cuenta que `npx expo prebuild` borra `android/app/build`, así que cada prebuild exige recompilar: la caché de build de Gradle lo deja en unos tres minutos en lugar de siete.
- **Bibliotecas nativas precompiladas de Expo**: `[expo-modules-core] Ignoring prebuilt libs: built for RN 0.88.1, installed RN 0.88.2 - building from source` significa que Expo aún no tiene binarios precompilados para el parche exacto de React Native en uso, así que expo-modules-core se compila desde el código fuente. No bajes la versión de `react-native`; vuelve a comprobarlo tras actualizar con `npx expo install --check`.
- **Salida de javac/Gradle ilegible**: en una consola GBK los mensajes del compilador pueden verse como mojibake. `plugins/with-gradle-performance.js` ya pasa `-Dfile.encoding=UTF-8` a la JVM de Gradle; si sigue ilegible, compila desde una consola `chcp 65001` o define `JAVA_TOOL_OPTIONS=-Dfile.encoding=UTF-8`.
- **Compilar solo la ABI que necesita el móvil**: `ORG_GRADLE_PROJECT_reactNativeArchitectures=arm64-v8a npx expo run:android` es mucho más rápido.
- **Instalación por adb en móviles Xiaomi**: cuando aparece `INSTALL_FAILED_USER_RESTRICTED`, el móvil está mostrando el diálogo de confirmación de instalación USB; pulsa «Continuar instalación» en el móvil y reintenta `adb install -r`.
- **adb inalámbrico con Metro**: `adb reverse tcp:8081 tcp:8081`.
- **SDK no encontrado tras prebuild**: `npx expo prebuild` puede regenerar todo `android/` y borrar `android/local.properties` en el proceso, tras lo cual Gradle informa `SDK location not found`. Con la variable de entorno `ANDROID_HOME` configurada, ese archivo deja de ser necesario.
