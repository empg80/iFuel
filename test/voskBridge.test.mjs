import { test } from "node:test";
import assert from "node:assert/strict";
import { attachVoskHost } from "../src/engineer/voskHost.ts";
import { createHostedVosk } from "../src/engineer/voskClient.ts";

// Puente app ↔ host de voz con un Vosk falso: comprueba el protocolo completo (carga, reconocedor, audio, resultado, cierre).
function setup({ failLoad = false } = {}) {
  const ch = new MessageChannel();
  const log = [];
  class FakeRec {
    constructor(rate, grammar) { this.rate = rate; this.grammar = grammar; this.samples = 0; this.h = []; log.push(["rec", rate, JSON.parse(grammar)]); }
    on(ev, fn) { if (ev === "result") this.h.push(fn); }
    acceptWaveformFloat(d, rate) { this.samples += d.length; log.push(["wave", d.length, rate]); }
    retrieveFinalResult() { for (const f of this.h) f({ result: { text: this.samples > 0 ? "borra la parada" : "" } }); }
    remove() { log.push(["rm"]); }
  }
  class FakeModel {
    constructor(url) { this.ev = {}; log.push(["model", url]); setTimeout(() => this.ev.load?.({ result: !failLoad }), 5); }
    on(ev, fn) { this.ev[ev] = fn; }
    terminate() { log.push(["term"]); }
    get KaldiRecognizer() { return FakeRec; }
  }
  let cleared = 0;
  attachVoskHost(ch.port2, {
    getModelCtor: async () => FakeModel, clearCache: async () => { cleared++; },
    captureDiag: (on) => { on("worker iniciado"); return () => {}; },
    createUrl: () => "blob:fake", revokeUrl: () => log.push(["revoke"]),
  });
  const diag = [];
  const client = createHostedVosk(ch.port1, () => log.push(["disposed"]), async () => new Uint8Array([1, 2, 3]).buffer);
  return { client, log, diag, ch, cleared: () => cleared };
}
const done = (c) => { c.ch.port1.close(); c.ch.port2.close(); };

test("carga, reconoce y libera a través del puente", async () => {
  const c = setup();
  await c.client.clearCache();
  assert.equal(c.cleared(), 1);
  const diag = [];
  const m = await c.client.createModel("blob:x", () => {}, (l) => diag.push(l));
  assert.deepEqual(diag, ["worker iniciado"]);
  const rec = new m.KaldiRecognizer(16000, JSON.stringify(["borra la parada", "[unk]"]));
  const texts = [];
  rec.on("result", (r) => texts.push(r.result.text));
  rec.acceptWaveformFloat(new Float32Array(2048), 16000);
  rec.retrieveFinalResult();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(texts, ["borra la parada"]);
  assert.ok(c.log.some((x) => x[0] === "wave" && x[1] === 2048 && x[2] === 16000));
  rec.remove(); m.terminate(); c.client.dispose();
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(c.log.some((x) => x[0] === "rm"));
  assert.ok(c.log.some((x) => x[0] === "term"));
  assert.ok(c.log.some((x) => x[0] === "disposed"));
  done(c);
});

test("un modelo que no carga rechaza con mensaje", async () => {
  const c = setup({ failLoad: true });
  await assert.rejects(c.client.createModel("blob:x"), /no pudo cargar el modelo/);
  done(c);
});

test("el host ignora mensajes malformados sin caerse", async () => {
  const c = setup();
  c.ch.port1.postMessage(null);
  c.ch.port1.postMessage({ t: "wave", rid: "x", data: "no" });
  c.ch.port1.postMessage({ t: "rec", rid: 1 });
  const m = await c.client.createModel("blob:x");
  assert.ok(m);
  done(c);
});

test("varias suscripciones a result en el mismo reconocedor reciben el resultado", async () => {
  const c = setup();
  const m = await c.client.createModel("blob:x");
  const rec = new m.KaldiRecognizer(16000, "[]");
  const a = [], b = [];
  rec.on("result", (r) => a.push(r.result.text)); rec.on("result", (r) => b.push(r.result.text));
  rec.acceptWaveformFloat(new Float32Array(10), 16000); rec.retrieveFinalResult();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([a.length, b.length], [1, 1]);
  done(c);
});
