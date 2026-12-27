import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// La voz del ingeniero (vosk-browser) corre en un worker creado desde un blob y ejecuta WebAssembly + eval.
// Con una CSP que no lo permita, el modelo se queda en "Cargando…" sin error (pasó en las betas 9 a 12).
const src = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
const directive = (name) => src.match(new RegExp(`"${name} ([^"]*)"`))?.[1] ?? "";

test("CSP permite el worker blob de Vosk (worker-src, script-src, connect-src)", () => {
  assert.match(directive("worker-src"), /\bblob:/);
  const script = directive("script-src");
  assert.match(script, /'wasm-unsafe-eval'/);
  assert.match(script, /'unsafe-eval'/);
  assert.match(script, /\bblob:/);
  assert.match(directive("connect-src"), /\bblob:/);
});

test("CSP sigue sin permitir contenido remoto ni scripts inline", () => {
  for (const d of ["default-src", "script-src", "connect-src"]) assert.doesNotMatch(directive(d), /https?:|\*|'unsafe-inline'/);
  assert.match(directive("object-src"), /'none'/);
});
