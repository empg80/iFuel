# Voz del ingeniero Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Órdenes por voz con el botón de hablar.
**Architecture:** main prepara el modelo (descarga zip → tar.gz); renderer carga Vosk, captura micrófono y ejecuta órdenes con `runEngineerCommand`.
**Tech Stack:** vosk-browser 0.0.8, fflate, Electron, React/TS, node --test.
**Spec:** docs/superpowers/specs/2026-12-26-voz-ingeniero-design.md

## Global Constraints
- Voz desactivada por defecto; permiso de micrófono solo con la voz activada y solo para la app.
- Gramática cerrada; "[unk]" nunca ejecuta nada.
- `tsc -b`, `npm test` y el empaquetado deben seguir en verde. Versión 0.1.8-beta.8.

## Review Focus
- Texto vacío / "[unk]" / frase fuera de lista → "No te he entendido", sin orden de boxes.
- Número fuera de rango ("añade cien litros") no se acepta.
- Soltar el botón sin hablar no deja el micro ni el reconocedor colgados.
- Modelo corrupto o descarga cortada → error visible y reintento, sin quedarse en "cargando".
- Pulsar de nuevo mientras responde no mezcla audios ni órdenes.

### Task 1: voiceGrammar.ts — frases, números y parseo
Files: Create `src/engineer/voiceGrammar.ts`, `test/voiceGrammar.test.mjs`.
Interfaces: `spanishNumber(n: number): string` (1–50), `buildGrammar(extra?: Record<string,string[]>): string[]`, `parseUtterance(text: string, extra?): { id: EngineerCommandId | "help"; amount?: number } | null`.
- [ ] Tests: "ultima vuelta"/"última vuelta" → lastLap; "añade seis litros" → fuelPlus amount 6; "quita un litro" → fuelMinus 1; "añade treinta y cinco litros" → 35; "añade cien litros" → null; "[unk]"/""/"hola" → null; "ayuda" → help; acentos y mayúsculas indiferentes; frases propias (`extra`) funcionan; `buildGrammar()` incluye "[unk]" y no tiene duplicados.
- [ ] Implementa, pasa tests, commit.

### Task 2: modelo — zip → tar.gz y caché
Files: Create `electron/voiceModel.cjs`, `test/voiceModel.test.mjs`.
Interfaces: `zipToVoskTarGz(zip: Uint8Array): Uint8Array`; `createVoiceModelManager({ dir, url, fetchFn?, onStatus }): { ensure(): Promise<string>, read(): Buffer }`.
- [ ] Tests: zip sintético con `vosk-model-small-es-0.42/am/final.mdl` y `conf/model.conf` → tar.gz con entradas `model/am/final.mdl`…; zip sin `am/final.mdl` → error; `ensure()` con fetch falso descarga una vez, informa progreso y la segunda llamada usa caché sin red; descarga cortada → error y sin fichero a medias.
- [ ] Implementa (fflate `unzipSync`, tar propio, `gzipSync`; escribir a `.tmp` y renombrar), pasa tests, commit.

### Task 3: main — ajuste, permisos, IPC y menú
Files: Modify `electron/main.cjs`, `electron/preload.cjs`, `src/global.d.ts`, `test/menu.test.mjs`.
- [ ] Clave `engineerVoice` (false) en estado y listas; menú Ingeniero "Voz del ingeniero (micrófono)" (checkbox); `ingeniero.json` con `micName`, `modelUrl`, `voicePhrases` validados en `readEngineerConfig`.
- [ ] Permisos: `media` de audio solo si `engineerVoice` y origen de la app; resto denegado.
- [ ] IPC `voice:ensure-model` (devuelve Uint8Array), evento `voice:status`.
- [ ] Tests de menú/permisos/IPC (con Electron simulado), commit.

### Task 4: motor de voz en el renderer
Files: Create `src/engineer/voiceEngine.ts`, `src/engineer/voiceStatus.ts`; Modify `src/engineer/useEngineer.ts`, `src/engineer/engineer.ts` (frases `help`, `unknown`), `src/components/EngineerBadge.tsx`.
- [ ] `voiceEngine`: import dinámico de vosk-browser, micrófono con `deviceId` por `micName`, `hold()` / `release(): Promise<string>` (cola 250 ms, timeout 1500 ms), limpieza de recursos.
- [ ] `useEngineer`: down → hold; up → release → `parseUtterance` → `runEngineerCommand` (amount → `fuelStep`) → hablar y enviar orden; desconocido → "No te he entendido".
- [ ] Indicador con estados de voz. `tsc -b`, tests, commit.

### Task 5: empaquetado, BACKLOG y publicación
- [ ] `npm version 0.1.8-beta.8`, `tsc -b`, `npm test`, `electron-builder --win --dir` (fflate y vosk dentro del asar), commit y push a main, actualizar BACKLOG.
