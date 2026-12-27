import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// La voz del ingeniero (vosk-browser) corre en un worker creado desde un blob y ejecuta WebAssembly + eval.
// Con una CSP que no lo permita, el modelo se queda en "Cargando…" sin error (pasó en las betas 9 a 12).
// Desde la beta.24 vive en voice-host.html (iframe con su CSP) y la CSP de la app ya no permite eval.
const src = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
const block = (name) => src.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\]\\.join`))?.[1] ?? "";
const directive = (b, name) => block(b).match(new RegExp(`"${name} ([^"]*)"`))?.[1] ?? "";

test("la CSP de la voz (host aislado) permite worker blob, WebAssembly y eval de Vosk", () => {
  assert.match(directive("HOST_CSP", "worker-src"), /\bblob:/);
  const script = directive("HOST_CSP", "script-src");
  assert.match(script, /'wasm-unsafe-eval'/);
  assert.match(script, /'unsafe-eval'/);
  assert.match(script, /\bblob:/);
  assert.match(directive("HOST_CSP", "connect-src"), /\bblob:/);
  assert.match(directive("HOST_CSP", "connect-src"), /\bdata:/);
  assert.equal(directive("HOST_CSP", "default-src"), "'none'");
});

test("la CSP de la app ya no permite eval ni WebAssembly, y deja cargar el host", () => {
  const script = directive("CSP", "script-src");
  assert.doesNotMatch(script, /unsafe-eval|wasm|blob:/);
  assert.match(directive("CSP", "frame-src"), /'self'/);
  assert.match(directive("CSP", "worker-src"), /'none'/);
  assert.match(directive("CSP", "connect-src"), /\bblob:/); // lee su propio blob del modelo
});

test("ninguna CSP permite contenido remoto ni scripts inline", () => {
  for (const b of ["CSP", "HOST_CSP"]) {
    for (const d of ["default-src", "script-src", "connect-src"]) assert.doesNotMatch(directive(b, d), /https?:|\*|'unsafe-inline'/);
    assert.match(directive(b, "object-src"), /'none'/);
  }
});

test("el build incluye la página del host", () => {
  assert.match(src, /"voice-host": "voice-host\.html"/);
});
