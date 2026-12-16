<div align="center">

<img src="assets/brand/tether-knot.svg" width="104" alt="Logo de Tether">

# Tether

**Una app móvil para Paseo que da gusto usar.**

Chatea desde el móvil con los agents de programación de tu ordenador: cualquier agent que Paseo pueda ejecutar.

[![Release](https://img.shields.io/github/v/release/EvATive7/Tether?style=flat-square&color=2F7A68)](https://github.com/EvATive7/Tether/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/EvATive7/Tether/release.yml?style=flat-square&label=build)](https://github.com/EvATive7/Tether/actions/workflows/release.yml)
[![Platform](https://img.shields.io/badge/platform-Android-2F7A68?style=flat-square)](https://github.com/EvATive7/Tether/releases/latest)
[![License](https://img.shields.io/github/license/EvATive7/Tether?style=flat-square&color=555)](LICENSE)

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · **Español**

<br>

<img src="docs/screenshots/showcase.png" alt="Tether: una conversación, el panel de modelo, el explorador de archivos y el modo oscuro">

</div>

<br>

## ¿Qué es Tether?

[Paseo](https://paseo.sh) ejecuta agents de programación en tu ordenador —Claude Code, Codex, Gemini, Pi y cualquier otro provider compatible— y te deja usarlos desde cualquier sitio. Resuelve bien la parte difícil: ejecutar los agents, gestionar los espacios de trabajo y conectar tu móvil mediante un relé cifrado de extremo a extremo.

Su propia app móvil, en cambio, es incómoda de usar en un teléfono. **Tether es otra interfaz para el mismo Paseo:** en el ordenador no cambia nada, y en el móvil tienes una app pensada solo para el móvil: desplazamiento fluido, tipografía cómoda, paneles y gestos, y un chat que se lee como un chat.

No hace falta instalar nada en el ordenador aparte de Paseo: Tether se empareja con tu daemon de siempre y ve los mismos agents.

## Funciones

<table>
<tr>
<td width="50%" valign="top">

### 💬 Un chat de verdad, no una terminal
Markdown, tablas y bloques de código se muestran como deben. Las llamadas a herramientas y el razonamiento se pliegan en una línea que puedes desplegar. Copia una respuesta entera o selecciona solo una parte.

### 🧠 Modelo, razonamiento y permisos
Cambia el modelo, el nivel de razonamiento y el modo de permisos a mitad de conversación; se aplica desde el siguiente mensaje. Aprueba o deniega el uso de herramientas desde el propio chat.

### 📎 Adjuntos
Envía fotos, imágenes de la cámara y archivos. Los archivos se suben primero a tu ordenador para que el agent los lea como cualquier otro.

</td>
<td width="50%" valign="top">

### ⏩ Sigue hablando mientras trabaja
Elige qué pasa al enviar durante un turno: dejarlo **En cola** para después, **Intercalar** el mensaje en el turno actual o **Interrumpir** y empezar de nuevo. Los mensajes en cola se pueden editar o borrar.

### 📂 Explora el espacio de trabajo
Abre los archivos del espacio de trabajo en modo de solo lectura. Texto, Markdown e imágenes se ven en la app; cualquier archivo se puede descargar al móvil.

### 📊 El uso del plan de un vistazo
Los límites de cada provider y cuándo se reinician, en una pantalla propia y arriba del panel de modelo. Muéstralos como usado o restante.

</td>
</tr>
</table>

**Además:** sigue el trabajo delegado en el panel de subagents · toca enlaces locales a archivos e imágenes para previsualizarlos y ve imágenes remotas dentro del chat · pulsa Atrás otra vez en menos de dos segundos para salir en Android · varios ordenadores y espacios de trabajo · comandos slash de la sesión del agent · búsqueda y archivo de conversaciones · temas claro y oscuro · respuesta háptica · 8 idiomas (English, 简体中文, 繁體中文, 日本語, 한국어, Français, Deutsch, Español).

## Capturas

<div align="center">
<table>
<tr>
<td align="center"><img src="docs/screenshots/chat-light.png" width="250" alt="Una conversación"><br><sub>Respuestas legibles, herramientas plegadas</sub></td>
<td align="center"><img src="docs/screenshots/model-sheet.png" width="250" alt="Panel de modelo"><br><sub>Modelo, razonamiento y uso del plan</sub></td>
<td align="center"><img src="docs/screenshots/files.png" width="250" alt="Explorador de archivos"><br><sub>Explora el espacio de trabajo</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/screenshots/chat-dark.png" width="250" alt="Modo oscuro"><br><sub>Modo oscuro</sub></td>
<td align="center" colspan="2"><img src="docs/screenshots/plan-usage.png" width="340" alt="Uso del plan"><br><sub>Uso del plan, como usado o restante</sub></td>
</tr>
</table>
</div>

<sub>Capturas con la interfaz en inglés.</sub>

## Primeros pasos

1. **En tu ordenador**, instala [Paseo](https://paseo.sh) y configura cualquier provider de agents compatible.
2. **En tu móvil**, descarga el último `app-release.apk` desde [Releases](https://github.com/EvATive7/Tether/releases/latest) e instálalo.
3. **Empareja.** En Tether, abre **Ajustes → Añadir ordenador con código QR** y escanea el código de emparejamiento de Paseo, o ejecuta `paseo daemon pair` en el ordenador y usa **Introducir enlace de emparejamiento**.
4. Elige un espacio de trabajo y saluda. 👋

> [!NOTE]
> Por ahora Tether solo está disponible para Android. Las claves de emparejamiento se guardan en el almacenamiento seguro del móvil, y toda la comunicación entre el móvil y el ordenador va cifrada de extremo a extremo por el relé de Paseo.

## Cómo funciona

```mermaid
flowchart LR
    phone["📱 Tether<br/><sub>tu móvil</sub>"]
    relay["🔒 Relé de Paseo<br/><sub>cifrado de extremo a extremo</sub>"]
    daemon["🖥️ Daemon de Paseo<br/><sub>tu ordenador</sub>"]
    agents["Cualquier agent de Paseo<br/><sub>Claude Code · Codex · Gemini · Pi · …</sub>"]
    phone <--> relay <--> daemon --> agents
```

- **Una conversación = un agent** en ese ordenador, trabajando en el espacio de trabajo elegido. El provider queda fijo al empezar la conversación; el modelo, el nivel de razonamiento y el modo de permisos se pueden seguir cambiando.
- **Trabajas en un ordenador y un espacio de trabajo a la vez.** Cámbialos desde la barra superior o desde arriba de la lista de conversaciones.
- **Solo se listan las conversaciones que iniciaste tú**, desde Tether o la app de Paseo. Los subagents y los agents en segundo plano no molestan.

## Preguntas frecuentes

<details>
<summary><b>¿Tether es la app oficial de Paseo?</b></summary>

No. Tether es un cliente independiente que se comunica con Paseo mediante su protocolo público. Paseo ejecuta tus agents; Tether es solo una forma más cómoda de hablar con ellos desde el móvil. Puedes seguir usando las apps de Paseo a la vez.
</details>

<details>
<summary><b>¿Con qué agents funciona?</b></summary>

Con todo lo que ejecute tu daemon de Paseo. Tether muestra los providers, modelos, niveles de razonamiento y modos de permisos que informa el daemon, así que un provider nuevo en Paseo aparece en Tether sin actualizar la app.
</details>

<details>
<summary><b>¿Mi código sale de mi ordenador?</b></summary>

Solo lo que el agent envía a su propio provider, igual que cuando lo usas en el escritorio. El relé solo reenvía tráfico cifrado entre el móvil y el daemon; Tether no tiene servidor propio.
</details>

<details>
<summary><b>¿Puedo conectar varios ordenadores?</b></summary>

Sí. Añade los que quieras en **Ajustes → Ordenadores**, ponles nombre y elige un espacio de trabajo predeterminado para cada uno.
</details>

<details>
<summary><b>¿Qué pasa si cierro la app mientras el agent trabaja?</b></summary>

Nada: el agent sigue en tu ordenador. Vuelve a abrir Tether y la conversación se pone al día.
</details>

<details>
<summary><b>¿Hay versión para iOS?</b></summary>

Todavía no. La app está hecha con Expo y React Native, así que una versión para iOS es posible, pero hoy solo se publica la de Android.
</details>

## Desarrollo

Tether es una app de Expo / React Native escrita en TypeScript. Compilar, ejecutar, la correspondencia con el protocolo, las publicaciones y los problemas conocidos están en **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)** (en inglés).

```bash
npm install
npx expo run:android --device --app-id com.evative7.tether.debug   # primera vez / cambios nativos
npx expo start --dev-client                                         # el día a día
npx tsc --noEmit && npx expo lint && npm test                       # antes de hacer commit
```

## Licencia

[MIT](LICENSE)
