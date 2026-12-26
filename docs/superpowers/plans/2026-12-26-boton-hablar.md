# Botón de hablar del ingeniero Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que cualquier volante/botonera/mando que Windows vea como dispositivo de juego pueda asignarse como botón de "pulsar para hablar" del ingeniero, detectando pulsar y soltar.

**Architecture:** Un servicio en el proceso principal (`joystickService.cjs`) abre con SDL todos los dispositivos de juego y emite eventos `down`/`up`. La lógica pura (identificar el botón asignado, sesión de asignación) vive aparte en `pttBindings.cjs` para poder probarla sin hardware. Las asignaciones se guardan en `ingeniero.json`; el renderer solo recibe `engineer:ptt` para reproducir un pitido (la voz se engancha en el paso siguiente).

**Tech Stack:** Electron main (CJS), `@kmamal/sdl` (N-API precompilado), `node --test`, React/TS en el renderer.

**Spec:** `docs/superpowers/specs/2026-12-26-boton-hablar-design.md`

## Global Constraints

- Solo Windows (iRacing); el módulo nativo debe empaquetarse en el instalador (`asarUnpack`).
- Cero código por marca; identificar dispositivo por `guid` + número de botón.
- Las órdenes de boxes siguen entrando solo por IPC, nunca por WebSocket.
- Si `@kmamal/sdl` no carga, la app arranca igual y el menú lo indica.
- Versión: `0.1.8-beta.4` (`npm version 0.1.8-beta.4 --no-git-tag-version`).
- Tests: `npm test` en la raíz debe seguir en verde.

## Review Focus

- Dos volantes con el mismo guid conectados: el botón asignado dispara de ambos (aceptable y documentado), nunca excepción.
- Dispositivo desconectado a mitad de pulsación: se emite `up` para no dejar el micro "pulsado" para siempre.
- `ingeniero.json` con `pttBindings` corrupto (no array, entradas sin guid o con botón negativo): se ignoran y no rompen la lectura.
- Pulsar el botón dos veces seguidas con `down` repetido sin `up`: no emite `down` duplicado.
- Cancelar o agotar el tiempo de "Asignar" (10 s) sin pulsar nada: no cambia las asignaciones.

---

### Task 1: Lógica pura de asignaciones (`pttBindings.cjs`)

**Files:**
- Create: `electron/pttBindings.cjs`
- Test: `test/pttBindings.test.mjs`

**Interfaces:**
- Produces:
  - `normalizeBindings(raw: unknown): Binding[]` con `Binding = {guid: string, name: string, button: number}`; descarta entradas inválidas y duplicados, máximo 8.
  - `bindingMatches(bindings: Binding[], dev: {guid: string}, button: number): boolean`
  - `createPttState(): {press(devKey: string, button: number): "down"|null, release(devKey: string, button: number): "up"|null, releaseAll(devKey: string): number}` — `press` devuelve `"down"` solo en la transición suelto→pulsado; `releaseAll` devuelve cuántos botones estaban pulsados.

- [ ] **Step 1: Escribe los tests** en `test/pttBindings.test.mjs` (usa `createRequire` para cargar el `.cjs`): `normalizeBindings` descarta no-array, sin guid, botón negativo/no entero, duplicados, y recorta a 8; `bindingMatches` por guid+button; `createPttState`: press→"down", segundo press→null, release→"up", release sin press→null, `releaseAll` devuelve el número de botones pulsados del dispositivo y los libera.
- [ ] **Step 2: Ejecuta** `node --test test/pttBindings.test.mjs`; esperado: FAIL (módulo no existe).
- [ ] **Step 3: Implementa** las tres funciones en `electron/pttBindings.cjs` (CJS, `module.exports`).
- [ ] **Step 4: Ejecuta** el test; esperado: PASS.
- [ ] **Step 5: Commit** `git add electron/pttBindings.cjs test/pttBindings.test.mjs && git commit -m "ptt: lógica pura de asignaciones de botón"`

### Task 2: Servicio de joystick (`joystickService.cjs`)

**Files:**
- Create: `electron/joystickService.cjs`
- Modify: `package.json` (dependencia `@kmamal/sdl`, `build.asarUnpack: ["node_modules/@kmamal/sdl/**"]`)
- Test: `test/joystickService.test.mjs`

**Interfaces:**
- Consumes: `createPttState` de Task 1.
- Produces: `createJoystickService({ loadSdl?: () => SdlLike, onButton: (e: {type: "down"|"up", dev: {key: string, guid: string, name: string}, button: number}) => void }): { start(): {ok: boolean, reason?: string}, stop(): void, devices(): Array<{key: string, guid: string, name: string, pressed: number[]}> }`. `loadSdl` por defecto hace `require("@kmamal/sdl")` con `process.env.SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS = "1"` fijado antes.

- [ ] **Step 1: Instala** `npm install @kmamal/sdl` y lee su README/typings en `node_modules/@kmamal/sdl` para confirmar los nombres reales (`joystick.devices`, `openDevice`, eventos `buttonDown`/`buttonUp`, `deviceAdd`/`deviceRemove`, `close`). Si difieren de lo supuesto, ajusta el `SdlLike` del test a la API real y anótalo en el commit.
- [ ] **Step 2: Escribe los tests** con un `SdlLike` falso (EventEmitter): al `start()` abre todos los dispositivos existentes; `buttonDown`/`buttonUp` producen `down`/`up` una vez cada uno; `down` repetido sin `up` no duplica; `deviceAdd` abre el nuevo; `deviceRemove` con botones pulsados emite `up` por cada uno y cierra; `loadSdl` que lanza → `start()` devuelve `{ok:false, reason}` sin lanzar; `stop()` cierra todo y es idempotente; `devices()` refleja botones pulsados.
- [ ] **Step 3: Ejecuta** `node --test test/joystickService.test.mjs`; esperado: FAIL.
- [ ] **Step 4: Implementa** `createJoystickService` usando `createPttState` para la deduplicación; `key` = `guid` + índice de instancia para distinguir dos mandos iguales.
- [ ] **Step 5: Ejecuta** el test; esperado: PASS.
- [ ] **Step 6: Comprueba el módulo real** `node -e "const s=require('@kmamal/sdl');console.log(Object.keys(s.joystick), s.joystick.devices.length)"` en el entorno de trabajo; esperado: carga sin error (0 dispositivos es normal). Si no carga en Linux por falta de librerías, déjalo anotado: la carga real se valida en Windows.
- [ ] **Step 7: Commit** `git add electron/joystickService.cjs test/joystickService.test.mjs package.json package-lock.json && git commit -m "ptt: servicio de joystick con SDL"`

### Task 3: Configuración y sesión de "Asignar" en el proceso principal

**Files:**
- Modify: `electron/main.cjs`, `electron/preload.cjs`, `src/global.d.ts`
- Test: `test/pttBindings.test.mjs` (añade casos)

**Interfaces:**
- Consumes: `normalizeBindings`, `bindingMatches` (Task 1); `createJoystickService` (Task 2).
- Produces:
  - `ENGINEER_DEFAULT.pttBindings = []` y `readEngineerConfig()` devuelve `pttBindings: normalizeBindings(user.pttBindings)`.
  - `createAssignSession(timeoutMs: number, onDone: (b: Binding | null) => void): {onButton(e): void, cancel(): void}` exportada desde `pttBindings.cjs`: el primer `down` de cualquier dispositivo resuelve con `{guid, name, button}`; el timeout o `cancel()` resuelven `null`.
  - Evento IPC `engineer:ptt` `{state: "down"|"up"}` al renderer cuando un botón asignado se pulsa/suelta (solo si `engineerEnabled`).
  - Preload: `onEngineerPtt(cb)`.

- [ ] **Step 1: Tests** de `createAssignSession` en `test/pttBindings.test.mjs` con temporizadores falsos (`mock.timers`): primer `down` resuelve y cierra la sesión; un segundo `down` no vuelve a llamar a `onDone`; timeout → `null`; `cancel()` → `null`; `up` ignorado.
- [ ] **Step 2: Ejecuta**; esperado: FAIL. Implementa `createAssignSession`; ejecuta; esperado: PASS.
- [ ] **Step 3: Integra en `main.cjs`:** arranca el servicio al iniciar (tras `registerEngineerShortcuts()`), pásalo a `stop()` en `before-quit`; con cada evento: si hay sesión de asignación activa, se le pasa; si no y `bindingMatches(...)`, se envía `engineer:ptt`. Guarda la asignación añadiéndola a `ingeniero.json` (mantén el resto del contenido del archivo del usuario; escribe solo las claves necesarias) y llama a `pushEngineerConfig()`.
- [ ] **Step 4: Menú Ingeniero:** añade "Asignar botón de hablar (pulsa un botón del volante)" (sesión de 10 s; notificación de sistema con el resultado o "No se detectó ningún botón"), "Quitar botones asignados", y una línea deshabilitada de estado ("Mando: no disponible (<reason>)" si `start()` falló).
- [ ] **Step 5: Preload/typing:** `onEngineerPtt` en `preload.cjs` y `src/global.d.ts`.
- [ ] **Step 6: Verifica** `node --check electron/main.cjs electron/preload.cjs && npx tsc --noEmit -p .`; esperado: sin salida.
- [ ] **Step 7: Commit** `git commit -am "ptt: asignar botón de hablar y evento engineer:ptt"`

### Task 4: Ventana "Ver botones"

**Files:**
- Create: `electron/joyDiag.html`, `electron/joyDiagPreload.cjs`
- Modify: `electron/main.cjs` (ventana + menú "Ver botones del volante")

**Interfaces:**
- Consumes: `service.devices()` (Task 2).
- Produces: ventana que refresca cada 100 ms la lista `{name, guid, pressed[]}` vía IPC `joydiag:get`; muestra "No se detecta ningún dispositivo" si está vacía y el motivo si el servicio no arrancó.

- [ ] **Step 1: Implementa** el handler `joydiag:get` (usa `handleTrusted` como el resto) y la ventana pequeña (400×420, sin menú, `contextIsolation`, solo el preload mínimo con `getDevices()`); HTML sin dependencias, texto en español, botones pulsados resaltados.
- [ ] **Step 2: Verifica** `node --check` de ambos `.cjs`. Revisa visualmente el HTML en el navegador integrado con datos simulados y confirma que lista y resalta.
- [ ] **Step 3: Commit** `git add electron/joyDiag.html electron/joyDiagPreload.cjs electron/main.cjs && git commit -m "ptt: ventana para ver botones del volante"`

### Task 5: Pitidos en el renderer y empaquetado

**Files:**
- Modify: `src/spotter/engine.ts` (`playPttCue`), `src/engineer/useEngineer.ts`, `package.json`
- Test: `test/spotterAlerts.test.mjs` no cambia; añade `test/pttCue.test.mjs` si `engine.ts` expone una función pura de frecuencias

**Interfaces:**
- Consumes: `window.ifuelOverlay.onEngineerPtt` (Task 3).
- Produces: `playPttCue(kind: "down" | "up", volume: number): void` — dos tonos cortos, agudo al pulsar y grave al soltar, mismo estilo que `playRejoinCue`.

- [ ] **Step 1: Implementa** `playPttCue` y suscribe `useEngineer` a `onEngineerPtt`: `down` → pitido agudo, `up` → pitido grave, con el volumen del spotter. Limpia la suscripción en el cleanup del efecto.
- [ ] **Step 2: Verifica** `npx tsc --noEmit -p . && npm test`; esperado: todo en verde.
- [ ] **Step 3: Empaquetado:** `npm version 0.1.8-beta.4 --no-git-tag-version`; ejecuta `npx electron-builder --dir` si el entorno lo permite y comprueba que `node_modules/@kmamal/sdl` queda en `app.asar.unpacked`; si no se puede construir aquí (Windows), deja la comprobación indicada en las notas de la Release.
- [ ] **Step 4: Commit y push** `git commit -am "v0.1.8-beta.4: botón de hablar del ingeniero (asignar y ver botones)" && git push origin HEAD:main`
- [ ] **Step 5:** Actualiza `claude/BACKLOG-v0.1.x.md` en el Project con la fase 1 hecha (beta.3), el botón de hablar (beta.4) y lo pendiente (voz).
