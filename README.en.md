<p align="center">
  <img src="docs/screenshots/hero.png" alt="iFuel · Fuel and strategy overlay for iRacing" width="100%">
</p>

<p align="center"><a href="README.md">Español</a> · <b>English</b></p>

# iFuel · Fuel and strategy overlay for iRacing

iFuel is a Windows desktop app that reads iRacing telemetry and shows it where you need it: an **overlay** on top of the game, a **pitboard** on a second screen, a **TV-style broadcast** for your streams, and a **lap analyzer** built from your `.ibt` files. Everything runs locally: no accounts, no external services.

Made by [Racing Day](https://www.youtube.com/@RacingDaySimracing) (sim racing, races and live streams in Spanish). Questions or ideas? Join the [Discord](https://discord.gg/eFJdPbFxGN) (Spanish-speaking community).

> **Status: stable.** Grab the latest from [Releases](https://github.com/empg80/iFuel/releases) and tell us what breaks (see [Session reports](#session-reports)). Need help? See [Support and community](#support-and-community). The app interface is currently in Spanish.

---

## Contents

- [Installation](#installation)
- [Getting started](#getting-started)
- [The three layouts](#the-three-layouts)
- [Widgets](#widgets)
- [Pit Clear Air](#pit-clear-air)
- [OBS and broadcast](#obs-and-broadcast)
- [Lap analysis (.ibt)](#lap-analysis-ibt)
- [Spotter](#spotter)
- [Privacy and security](#privacy-and-security)
- [Session reports](#session-reports)
- [Support and community](#support-and-community)
- [Development](#development)
- [Roadmap](#roadmap)
- [Credits and license](#credits-and-license)

---

## Installation

**Requirements:** 64-bit Windows 10/11 and iRacing on the same PC. You do not need Node.js or anything else.

**Installer (recommended):** download `iFuel-Setup-<version>.exe` from [Releases](https://github.com/empg80/iFuel/releases), run it and keep the default folder (per-user install). The installed version updates itself.

**Portable:** download `iFuel-<version>-win-x64.zip`, extract it into a folder of your own (for example `C:\Programs\iFuel`) and run `iFuel.exe`. The portable version only notifies you about new releases.

Windows may show a **SmartScreen** warning ("Windows protected your PC") because the app is not code-signed yet. Click **More info → Run anyway**. You can verify the zip with the SHA-256 published with each release.

> **Windows 11 notice:** if "Smart App Control" blocks the installer (the executables are not signed yet), you need to turn it off in Windows Security → App & browser control. We are working on getting a digital signature to avoid this.

---

## Getting started

1. Open iFuel. The main window has this menu: **Widgets · Pantalla y posición (screen and position) · Replay / retransmisión (broadcast) · Spotter · OBS: copiar URL de widget (copy widget URL) · Avanzado (advanced) · Prueba BETA (beta testing)**.
2. Start iRacing and get on track. Until data arrives, widgets show "Waiting for iRacing data…".
3. In **Pantalla y posición** pick the monitor for the overlay (normally the one where you play).
4. Press **Ctrl+Shift+L** to enter edit mode, drag the widgets where you want them, then press it again to lock them (from then on the overlay no longer gets in the way of the mouse).
5. **Ctrl+Shift+H** hides or shows the overlay. The system tray icon has the full menu.

Positions, scales and settings are saved automatically and do not change when you switch layouts.

---

## The three layouts

Switch from the main window. Each layout remembers its monitor, position and size.

### Free layout (overlay on the game)

A transparent, always-on-top, click-through window. Each widget can be moved, scaled and enabled or disabled independently. Meant for the monitor where you watch iRacing. With the overlay locked, widgets are **only shown while you are in the car** (not in the garage, replay or menus) so they never get in the way when you are not driving; turn it off in *Screen and position → Hide widgets out of car*.

**Triple screen:** under *Overlay screen → Use all screens at once* the overlay spans every monitor and you can drag widgets onto the side screens. The floating **iF** button also opens a panel to show or hide each widget and lock or unlock the overlay without going to the system tray (it can be dragged and turned off).

### Pitboard (second screen)

A 1280×800 screen meant for a small monitor or tablet next to your wheel, with four tabs:

| Tab | What it is for |
| --- | --- |
| **Estrategia** (Strategy) | Timing, flag alerts, standings by class with tyres, pit plan with a clear-air window, race rules, tyre status and car settings (BIAS, TC, ABS). |
| **Dashboard** | Full-screen steering-wheel dashboard: gear, speed, deltas, fuel, tyre temperatures, traffic and settings. |
| **Planificador** (Planner) | Plan endurance races: stints, stops, refuelling and driver changes with several drivers. |
| **Análisis** (Analysis) | Lap analysis from `.ibt` files (see [below](#lap-analysis-ibt)). |

<p align="center">
  <img src="docs/screenshots/pitboard-strategy.png" alt="Pitboard · Strategy" width="49%">
  <img src="docs/screenshots/pitboard-planner.png" alt="Pitboard · Planner" width="49%">
</p>

### Replay / broadcast

A window of its own with the TV-style broadcast, ideal for watching replays or capturing in OBS. It shows the standings tower (in phases, with per-class tabs), the camera driver card (speed, best and last lap, tyre and stops), circuit info and weather, and the window closes by itself when you close iFuel.

- **3 designs:** TV, Ribbon (bottom bar) and Pylon (side tower).
- **6 palettes:** Cyan, F1, Green, Orange, Mono and a custom one (background and two accents).
- **Gap** against the leader or the car ahead, optional guides and tower rotation speed.

<p align="center">
  <img src="docs/screenshots/replay-designs.png" alt="Replay: 3 designs and palettes" width="100%">
</p>

---

## Widgets

<p align="center">
  <img src="docs/screenshots/real-fuel.png" alt="Fuel" height="300">
  <img src="docs/screenshots/demo-standings.png" alt="Standings" height="300">
  <img src="docs/screenshots/real-info-column.png" alt="Weather and session" height="300">
</p>

| Widget | What it shows |
| --- | --- |
| **Fuel** | Tank, fuel per lap (last and 2/5/10-lap averages), laps and time remaining, refuel needed, earliest pit (EARLY PIT), number of stops and target stints. With settings for minimum lap, minimum fuel and safety laps. A click toggles compact and full view. |
| **Standings** | Live standings by class with car number, tyre, iRating, best lap, gap, stint, last stop, and PIT, penalty and flag tags. In a race it shows each class's **SOF** and, next to every driver's iRating, the **estimated change** (+N green, −N red) if the race ended now; it is an estimate, as iRacing does not publish its formula. Names as "N. Surname". Fixed width so it never jumps around. |
| **Battle / relative** | Your class position and the cars ahead and behind, in class and on track, with gaps and deltas, colour-coded by class. |
| **Flags** | Yellow (distance and time to the incident), debris and blue flag (which car is lapping you and in how many seconds). |
| **[Pit clear air](#pit-clear-air)** | Tells you whether to pit now or wait, based on the traffic expected at pit exit. |
| **Pit helper** | Pit speed limiter and your pit box call. |
| **Steering-wheel dashboard** | Gear, speed, delta, fuel, tyres, traffic with the driver's initial and surname (`#99 K. Palacios`) and settings (BIAS, TC1, TC2, ABS, MAP). |
| **Fast traffic** | Warning when a faster class is catching you in multiclass races. |
| **Weather and session** | Temperatures, track wetness, wind and rain forecast, plus your position, lap and times. |
| **Tyres and car** | Tyre temperature and wear and car settings (BIAS, TC, ABS). |
| **Race rules** | Mandatory stops, minimum pit time and maximum stint, with warnings. |

<p align="center">
  <img src="docs/screenshots/real-dashboard.png" alt="Steering-wheel dashboard" height="220">
  <img src="docs/screenshots/real-battle.png" alt="Battle" height="220">
  <img src="docs/screenshots/real-pit-helper.png" alt="Pit helper" height="110">
  <img src="docs/screenshots/real-pit-clear-air.png" alt="Pit clear air" height="140">
</p>

<p align="center">
  <img src="docs/screenshots/flags.png" alt="Flags: yellow, debris and blue" width="45%">
</p>

---

## Pit Clear Air

This is the widget that sets us apart: it answers the key question of a pit stop, **which lap should I pit on to come out in clean air?** It combines fuel, the pit window and expected traffic into a single call.

<p align="center">
  <img src="docs/screenshots/pit-clear-air-wait.png" alt="Pit clear air: wait" width="30%">
  <img src="docs/screenshots/pit-clear-air-go.png" alt="Pit clear air: box, clean air" width="30%">
  <img src="docs/screenshots/pit-clear-air-busy.png" alt="Pit clear air: traffic" width="30%">
</p>

**How it works**

1. It projects where you would rejoin: your track position minus the time you lose in the stop (measured from your own stops, or estimated until there is data).
2. It advances every other car at its own pace through the whole stop.
3. It counts the cars that would end up within ±3 s of your exit (the clean-air zone). In multiclass it adds, at half weight, the faster cars that will catch you and the slower ones you will have to pass.
4. It repeats this for each lap of your pit window and recommends the best one.

**What you see:** `WAIT n LAPS` when waiting is better, `BOX NEXT LAP` when the current lap is the best option, per-lap bars (green clean air, amber one car, red two or more), the car closest to your exit with its gap, the pit loss and the litres to add. It also appears as a traffic ribbon in the Pitboard dashboard and as an OBS widget.

---

## OBS and broadcast

iFuel serves the app at `http://127.0.0.1:7071` and every widget has its own page with a **transparent background**, ready for an OBS *Browser Source*. The easiest way is the **"OBS: copiar URL de widget"** menu; you can also type them by hand:

| Widget | URL |
| --- | --- |
| Fuel | `http://127.0.0.1:7071/#/obs/fuel` |
| Standings | `http://127.0.0.1:7071/#/obs/standings` |
| Battle / relative | `http://127.0.0.1:7071/#/obs/relative` |
| Pit clear air | `http://127.0.0.1:7071/#/obs/pitclear` |
| Yellow flag | `http://127.0.0.1:7071/#/obs/yellow` |
| Driver, weather, car, dashboard | `…/#/obs/driver`, `…/#/obs/weather`, `…/#/obs/car`, `…/#/obs/dash` |
| Fast traffic and pit helper | `…/#/obs/traffic`, `…/#/obs/pithelper` |

**Full broadcast** (1920×1080, transparent background):

```
http://127.0.0.1:7071/#/replay?design=ribbon&palette=f1&gap=interval&guides=1&phase=10&serie=My%20League
```

| Parameter | Values |
| --- | --- |
| `design` | `tv` · `ribbon` · `pylon` |
| `palette` | `cyan` · `f1` · `green` · `orange` · `mono` · `custom` |
| `gap` | `leader` (against the leader) · `interval` (against the car ahead) |
| `guides` | `1` shows guide frames in the reserved slots (e.g. for the circuit map) · `0` hides them |
| `phase` | seconds per tower phase: `5` · `10` · `15` · `20` |
| `serie` | title text (your league or series name) |

---

## Lap analysis (.ibt)

The **Análisis** tab of the pitboard opens the `.ibt` files iRacing saves in your telemetry folder and analyzes your session:

- Detects laps by start/finish line crossing, discards non-comparable ones (pit laps, off-tracks) and computes your **ideal lap**, average and deviation.
- **Session evolution** chart and a lap table with the difference to your best.
- Compare any lap against your best: speed, brake and throttle over distance and **time lost accumulated per corner**.
- **Track map** coloured by speed with every corner marked (highlight it from the table).
- **Fast lap only:** limit the analysis to your best lap.
- **Compare with another driver:** load another driver's `.ibt` from the same track and compare corner by corner.
- **Optimal lap:** adds up your best zones and tells you, corner by corner, where to gain time (brake later, brake pressure, minimum speed, earlier throttle) compared with your fastest lap in each zone.

<p align="center">
  <img src="docs/screenshots/pitboard-analysis.png" alt="Pitboard · Lap analysis" width="80%">
</p>

The analysis runs in a separate process so it does not affect the overlay, and it has size and time limits.

---

## Spotter

A built-in voice assistant using natural pre-recorded Spanish voices (the system voice as a fallback). Each alert can be turned on or off separately, the phrases are editable in `spotter-frases.json` (menu **Spotter → Editar frases**) and it is muted in the pits and in the replay.

| Category | Alerts |
| --- | --- |
| **Cars around** | Left, right, three wide, two on one side and clear. |
| **Flags** | Blue flag (with the number of the car lapping you), yellow with distance, debris, stopped car and chequered flag. |
| **Strategy** | Critical fuel, pit window open, pit entry and last lap. |
| **Weather** | Rain risk, rain starts and stops. |

---

## Privacy and security

- **Everything is local.** The telemetry server listens only on `127.0.0.1:7071`; iFuel sends no telemetry to any service and asks for no accounts. The only external connection is the optional new-version check (a public query to `api.github.com`, sending none of your data); turn it off under *Avanzado → Comprobar actualizaciones automáticamente*. It downloads and installs nothing: it only notifies you and opens the release page.
- Only the app itself can use its internal channels; windows cannot navigate to other pages or open new windows, and all browser permissions (camera, microphone, USB…) are denied.
- The server validates the `Host` header and sends security headers.
- Electron is packaged with its security *fuses* enabled (no `RunAsNode`, no `NODE_OPTIONS`, no inspector, loading only from `app.asar`).
- `.ibt` reading has size limits and the analysis runs with memory and time caps.
- Dependencies are checked with `npm audit`.

---

## Session reports

iFuel records every session on its own and, when you close it, saves a `.zip` with the recording and the log in `Documents\iFuel-informes`. **It is never sent automatically**: it is there to attach when you report a problem, and no folder opens by itself. Before sharing it, keep in mind that the log may include paths from your PC (for example, your Windows user name).

The **Informes de sesión** menu lets you turn recording off (applies on restart), generate a report now, open the folder or **delete reports** (all, keep the last 5, or those older than 30 days).

Beta builds (`-beta.N`) always record and save to `Documents\iFuel-beta`. The procedure for a test with iRacing is in [`docs/PRUEBA-REAL.md`](docs/PRUEBA-REAL.md) (Spanish) and the notes for each beta are in [`docs/PRUEBA-BETA.txt`](docs/PRUEBA-BETA.txt).

## Support and community

- **Help and questions:** the support channel on the [Racing Day Discord](https://discord.gg/eFJdPbFxGN) (Spanish-speaking community). If something breaks, attach the `.zip` from [Session reports](#session-reports).
- **Bugs and feature requests:** open a [GitHub issue](https://github.com/empg80/iFuel/issues) (English or Spanish).
- **Videos, streams and news:** [Racing Day website](https://racingday-simracing.netlify.app) and [YouTube](https://www.youtube.com/@RacingDaySimracing).
- **Another tool from the channel:** [iRacing Optimizer](https://github.com/empg80/iRacing-Optimizer), to analyze and tune iRacing graphics performance.

## Development

**Stack:** Electron 40 · React 19 · Vite · TypeScript, with a Node telemetry server (`iFuel-telemetry-node`, based on [`irsdk-node`](https://github.com/bengsfort/irsdk-node)) that publishes data over WebSocket at `ws://127.0.0.1:7071/ifuel` and serves the app over HTTP on the same port. Inside the app the server starts by itself.

```bash
git clone https://github.com/empg80/iFuel.git
cd iFuel
npm install
(cd iFuel-telemetry-node && npm install)

npm run dev             # Vite + Electron (also starts the telemetry server)
npm run lint            # code check
npm run build           # build the client
npm test                # client and server tests (no iRacing needed)
npm run electron:build  # package the app (on Windows, builds the zip with electron-builder)
```

Tests use a simulated iRacing SDK, so they run on any OS. `ANALYZE=1 npm run build` also writes `stats.html` with the bundle report.

Key files:

| Path | Contents |
| --- | --- |
| `electron/main.cjs` | Windows, layouts, tray, IPC and security. |
| `iFuel-telemetry-node/` | Telemetry server, `.ibt` analyzer, static server. |
| `src/useIfuelWebSocket.ts` | Telemetry reading, averages, strategy and pit clear air. |
| `src/FreeLayout.tsx`, `src/PitboardLayout.tsx` | Free and pitboard layouts. |
| `src/components/ReplayBroadcast.tsx` | Broadcast: tower, circuit and driver card. |
| `docs/` | Roadmap, test notes, screenshots and mockups. |

---

## Roadmap

The roadmap and per-version notes are in [`docs/ROADMAP.md`](docs/ROADMAP.md) (Spanish). News is announced on the [Discord](https://discord.gg/eFJdPbFxGN).

---

## Credits and license

- Design and testing: **Racing Day** ([web](https://racingday-simracing.netlify.app) · [YouTube](https://www.youtube.com/@RacingDaySimracing) · [Discord](https://discord.gg/eFJdPbFxGN)).
- Telemetry reading: [`irsdk-node`](https://github.com/bengsfort/irsdk-node). Fonts: [Barlow](https://github.com/jpt/barlow) and Barlow Condensed (SIL Open Font License).
- iRacing is a trademark of iRacing.com Motorsport Simulations. iFuel is an independent project and is not affiliated with iRacing.
- **License:** [MIT](LICENSE). The Racing Day name and logo are **not** covered by the license: they may not be reused without permission.
