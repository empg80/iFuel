# Botón de hablar del ingeniero (paso 1 de la fase 2)

## Intención
El ingeniero por voz (estilo Crew Chief) necesita un botón de "pulsar para hablar" en el volante. Antes de añadir reconocimiento de voz hay que resolver cómo asignar y leer ese botón en cualquier volante, de cualquier marca.

## Objetivos
- Leer pulsar y soltar de cualquier dispositivo de juego que Windows exponga (volantes, botoneras, mandos), sin código por marca.
- Funcionar con iRacing en primer plano.
- "Asignar botón de hablar": el primer botón pulsado de cualquier dispositivo queda guardado (nombre/guid del dispositivo + número de botón) en `ingeniero.json`. Varios botones posibles (uno por volante).
- "Ver botones": ventana con dispositivos detectados y botones pulsados en vivo, para diagnosticar sin joy.cpl.
- Pitido al pulsar y otro al soltar (prueba; la voz se engancha en el paso siguiente).

## No objetivos
- Reconocimiento de voz, interpretación de frases (pasos siguientes).
- Soporte por marca, force feedback, ejes.

## Anti-objetivos
- Que dependa de SimHub o de un volante concreto.
- Que cualquier cosa recibida por WebSocket pueda disparar órdenes de boxes (se mantiene solo IPC).

## Restricciones
- Módulo nativo en Electron: binarios precompilados N-API, `asarUnpack` en electron-builder; debe empaquetarse en el instalador de Windows.
- Windows únicamente (iRacing).

## Enfoques
1. SDL joystick con `@kmamal/sdl` (elegido): genérico, pulsar/soltar, sin foco, precompilado.
2. `node-hid`: más bajo nivel, hay que interpretar descriptores por dispositivo; descartado.
3. Gamepad API de Chromium: requiere foco de ventana; descartado.
Plan B para dispositivos no visibles: asignar una tecla, solo modo alternar (sin detectar soltar).

## Decidido
Módulo en proceso principal, estado y asignaciones en `ingeniero.json`, menú Ingeniero con "Asignar botón de hablar" y "Ver botones", publicado como v0.1.8-beta.4.

## Para quien construya
Formato exacto de la ventana de diagnóstico, identificación estable del dispositivo (guid vs nombre), reintentos si el dispositivo se desconecta.
