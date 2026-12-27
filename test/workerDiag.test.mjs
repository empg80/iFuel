import { test } from "node:test";
import assert from "node:assert/strict";
import { captureWorkerDiag, diagBootstrap } from "../src/engineer/workerDiag.ts";

globalThis.URL.createObjectURL ??= () => "blob:diag";

function fakeTarget() {
  const made = [];
  class W {
    constructor(url, opts) { this.url = url; this.opts = opts; this.h = {}; made.push(this); }
    addEventListener(ev, fn) { (this.h[ev] ??= []).push(fn); }
    emit(ev, e) { (this.h[ev] ?? []).forEach((f) => f(e)); }
  }
  return { target: { Worker: W }, made, W };
}

test("el arranque reenvía console, errores y rechazos y carga el worker original", () => {
  const code = diagBootstrap("blob:file:///abc");
  assert.match(code, /importScripts\("blob:file:\/\/\/abc"\)/);
  for (const k of ["log", "warn", "error"]) assert.ok(code.includes(`"${k}"`));
  assert.match(code, /unhandledrejection/);
  assert.match(code, /__diag/);
});
test("reenvía los mensajes __diag del worker y restaura Worker al terminar", () => {
  const { target, made, W } = fakeTarget();
  const got = [];
  const restore = captureWorkerDiag((l) => got.push(l), target);
  assert.notEqual(target.Worker, W, "durante la carga Worker está envuelto");
  const w = new target.Worker("blob:orig", { name: "v" });
  assert.equal(made.length, 1);
  assert.equal(w.opts.name, "v");
  w.emit("message", { data: { __diag: "log: Creating model" } });
  w.emit("message", { data: { event: "load", result: true } }); // mensajes de Vosk: se ignoran
  w.emit("message", { data: null });
  w.emit("error", { message: "boom" });
  assert.deepEqual(got, ["log: Creating model", "error del worker: boom"]);
  restore();
  assert.equal(target.Worker, W, "Worker vuelve a ser el original");
});
test("si falla al envolver la URL, el worker se crea igualmente", () => {
  const { target, made } = fakeTarget();
  const orig = URL.createObjectURL;
  URL.createObjectURL = () => { throw new Error("sin blobs"); };
  try {
    captureWorkerDiag(() => {}, target);
    new target.Worker("blob:orig");
    assert.equal(made[0].url, "blob:orig");
  } finally { URL.createObjectURL = orig; }
});
