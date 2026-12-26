import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { zipSync, gunzipSync, strToU8 } from "fflate";
const require = createRequire(import.meta.url);
const { zipToVoskTarGz, createVoiceModelManager } = require("../electron/voiceModel.cjs");

function readTar(u8) {
  const out = {}; let off = 0;
  while (off + 512 <= u8.length && u8[off] !== 0) {
    const h = u8.subarray(off, off + 512);
    const str = (a, b) => new TextDecoder().decode(h.subarray(a, b)).replace(/\0.*$/s, "");
    const name = (str(345, 500) ? str(345, 500) + "/" : "") + str(0, 100);
    const size = parseInt(str(124, 136).trim() || "0", 8);
    const type = String.fromCharCode(h[156]);
    let sum = 0; for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
    assert.equal(parseInt(str(148, 156).trim(), 8), sum, "checksum " + name);
    out[name] = { type, data: u8.subarray(off + 512, off + 512 + size) };
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}
const fakeZip = () => zipSync({
  "vosk-model-small-es-0.42/am/final.mdl": strToU8("MDL"),
  "vosk-model-small-es-0.42/conf/model.conf": strToU8("--sample-frequency=16000\n"),
  "vosk-model-small-es-0.42/graph/phones/word_boundary.int": strToU8("1 nonword\n"),
  "vosk-model-small-es-0.42/README": strToU8("hola"),
});

test("zipToVoskTarGz: carpeta raíz → model/, con directorios y checksums válidos", () => {
  const tar = readTar(gunzipSync(zipToVoskTarGz(fakeZip())));
  assert.equal(new TextDecoder().decode(tar["model/am/final.mdl"].data), "MDL");
  assert.equal(new TextDecoder().decode(tar["model/conf/model.conf"].data), "--sample-frequency=16000\n");
  assert.ok(tar["model/graph/phones/word_boundary.int"]);
  assert.equal(tar["model/am/"].type, "5");
  assert.equal(tar["model/graph/phones/"].type, "5");
  assert.ok(!Object.keys(tar).some((k) => k.startsWith("vosk-model")));
});
test("zipToVoskTarGz: sin am/final.mdl o no-zip → error", () => {
  assert.throws(() => zipToVoskTarGz(zipSync({ "x/readme": strToU8("a") })), /final\.mdl/);
  assert.throws(() => zipToVoskTarGz(new Uint8Array([1, 2, 3])));
});

function fakeFetch(zip, { cut = false, counter } = {}) {
  return async () => {
    if (counter) counter.n++;
    const data = cut ? zip.subarray(0, zip.length >> 1) : zip;
    const half = data.length >> 1;
    return {
      ok: true, status: 200,
      headers: { get: (h) => (h.toLowerCase() === "content-length" ? String(zip.length) : null) },
      body: { getReader() { let i = 0; const parts = [data.subarray(0, half), data.subarray(half)]; return { async read() { return i < 2 ? { done: false, value: parts[i++] } : { done: true }; } }; } },
    };
  };
}

test("ensure: descarga una vez, informa del progreso y la segunda vez usa la caché", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vm-"));
  const counter = { n: 0 }; const states = [];
  const mgr = createVoiceModelManager({ dir, url: "https://x/vosk-model-small-es-0.42.zip", fetchFn: fakeFetch(fakeZip(), { counter }), onStatus: (s) => states.push(s) });
  const p1 = await mgr.ensure();
  assert.ok(fs.existsSync(p1) && p1.endsWith(".tar.gz"));
  assert.ok(states.some((s) => s.state === "downloading" && s.pct > 0));
  assert.equal(states.at(-1).state, "ready");
  await mgr.ensure();
  assert.equal(counter.n, 1);
  assert.ok(mgr.read().length > 20);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith(".tmp")), []);
});
test("ensure: llamadas simultáneas comparten una sola descarga", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vm-"));
  const counter = { n: 0 };
  const mgr = createVoiceModelManager({ dir, url: "https://x/m.zip", fetchFn: fakeFetch(fakeZip(), { counter }), onStatus() {} });
  await Promise.all([mgr.ensure(), mgr.ensure(), mgr.ensure()]);
  assert.equal(counter.n, 1);
});
test("ensure: descarga cortada → error, sin fichero a medias y se puede reintentar", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vm-"));
  const states = [];
  let cut = true;
  const zip = fakeZip();
  const mgr = createVoiceModelManager({ dir, url: "https://x/m.zip", fetchFn: (u) => fakeFetch(zip, { cut })(u), onStatus: (s) => states.push(s) });
  await assert.rejects(mgr.ensure());
  assert.equal(states.at(-1).state, "error");
  assert.deepEqual(fs.readdirSync(dir), []);
  cut = false;
  assert.ok(await mgr.ensure());
});
test("ensure: respuesta HTTP de error → error claro", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vm-"));
  const mgr = createVoiceModelManager({ dir, url: "https://x/m.zip", fetchFn: async () => ({ ok: false, status: 404, headers: { get: () => null } }), onStatus() {} });
  await assert.rejects(mgr.ensure(), /404/);
});
