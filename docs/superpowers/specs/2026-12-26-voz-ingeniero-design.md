# Voz del ingeniero (paso 2 de la fase 2)

## Intención
Estilo Crew Chief: mantienes el botón de hablar del volante, dices una orden ("última vuelta", "añade seis litros") y el ingeniero responde por voz y, si procede, cambia la parada. Sin memorizar teclas.

## Objetivos
- Reconocimiento de voz en español, sin conexión, con lista cerrada de frases (gramática Vosk) y variantes naturales.
- Escucha solo mientras se mantiene el botón (+250 ms de cola al soltar). Pitido al empezar y al terminar (ya existe).
- Reutiliza `runEngineerCommand` (respuestas, tope del depósito, confirmación hablada).
- "Añade/quita N litros" con N de 1 a 50 dicho por voz.
- Si no entiende: "No te he entendido" y no toca boxes. Orden "ayuda".
- Voz desactivada por defecto (menú Ingeniero → Voz del ingeniero (micrófono)); selección de micrófono por nombre en `ingeniero.json` (`micName`), frases propias en `voicePhrases`.
- El indicador muestra el estado: descargando modelo, cargando voz, lista, escuchando, error.

## No objetivos
- Preguntas libres, avisos proactivos, palabra de activación (fases posteriores).
- Otros idiomas (solo español).

## Anti-objetivos
- Micrófono abierto sin que el usuario lo active; ninguna orden de boxes sin pasar por IPC desde la app; enviar audio fuera del equipo.

## Restricciones
- `vosk-browser@0.0.8` (WASM en worker; `new model.KaldiRecognizer(sampleRate, grammarJson)`; el modelo se carga desde un `.tar.gz` con carpeta `model/`).
- Modelo oficial `vosk-model-small-es-0.42.zip` (≈39 MB, Apache 2.0) de alphacephei.com: se descarga una vez en el proceso principal, se convierte a `.tar.gz` (fflate) y se guarda en userData. URL sobrescribible en `ingeniero.json` (`modelUrl`).
- Permiso de micrófono solo para la página de la app y solo con la voz activada.
- Windows + iRacing; probado solo con tests (micrófono y precisión los valida el usuario).

## Enfoques
1. Vosk en el renderer (elegido): sin dependencias de Windows, funciona para cualquiera.
2. Reconocimiento de Windows (System.Speech/SAPI): necesita paquete de idioma instalado; descartado.
3. whisper.cpp: más pesado y lento para frases cortas; descartado.

## Decidido
Pila: main descarga/convierte/cachea el modelo; renderer carga Vosk (import dinámico), captura micrófono con Web Audio (ScriptProcessor), una gramática cerrada generada desde `voiceGrammar.ts`; `useEngineer` enlaza botón → escucha → orden.
