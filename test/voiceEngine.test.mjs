import { test } from "node:test";
import assert from "node:assert/strict";
import { createVoiceEngine } from "../src/engineer/voiceEngine.ts";

globalThis.URL.createObjectURL ??= () => "blob:x";
globalThis.URL.revokeObjectURL ??= () => {};

function rig({ say = ["añade seis litros"], fail = null } = {}) {
  const log = { states: [], fed: 0, grammar: null, rate: null, removed: 0, stopped: 0, terminated: 0, closed: 0, deviceIds: [] };
  let processor;
  class Rec {
    constructor(rate, grammar) { log.rate = rate; log.grammar = JSON.parse(grammar); this.h = []; }
    on(ev, fn) { if (ev === "result") this.h.push(fn); }
    acceptWaveformFloat() { log.fed++; }
    retrieveFinalResult() { setTimeout(() => this.h.forEach((f) => say.forEach((t) => f({ result: { text: t } }))), 5); }
    remove() { log.removed++; }
  }
  const model = { KaldiRecognizer: Rec, terminate: () => log.terminated++ };
  const track = { stop: () => log.stopped++, getSettings: () => ({ deviceId: "default" }) };
  class AC {
    constructor(o) { this.sampleRate = o.sampleRate; this.destination = {}; }
    resume() { return Promise.resolve(); }
    close() { log.closed++; return Promise.resolve(); }
    createMediaStreamSource() { return { connect() {} }; }
    createScriptProcessor() { processor = { connect() {}, disconnect() {}, onaudioprocess: null }; return processor; }
  }
  const deps = {
    createModel: async () => { if (fail) throw new Error(fail); return model; },
    AudioContextCtor: AC,
    mediaDevices: {
      getUserMedia: async (c) => { log.deviceIds.push(c.audio.deviceId?.exact ?? "default"); return { getAudioTracks: () => [track], getTracks: () => [track] }; },
      enumerateDevices: async () => [{ kind: "audioinput", label: "Micro USB Blue Yeti", deviceId: "yeti" }, { kind: "audioinput", label: "Realtek", deviceId: "default" }],
    },
  };
  const eng = createVoiceEngine({
    loadModelBytes: async () => new Uint8Array([1, 2, 3]),
    getGrammar: () => ["última vuelta", "[unk]"],
    getMicName: () => rig.mic ?? "",
    onState: (s) => log.states.push(s.phase),
  }, deps);
  const feed = () => processor.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(2048) } });
  return { eng, log, feed };
}

test("start: descarga, carga, abre el micro y queda lista", async () => {
  rig.mic = "";
  const { eng, log } = rig();
  await eng.start();
  assert.deepEqual(log.states, ["downloading", "loading", "ready"]);
  assert.equal(eng.isReady(), true);
  assert.deepEqual(log.deviceIds, ["default"]);
});
test("micrófono por nombre: usa el dispositivo que coincide", async () => {
  rig.mic = "yeti";
  const { eng, log } = rig();
  await eng.start();
  assert.deepEqual(log.deviceIds, ["default", "yeti"]);
  assert.equal(log.stopped, 1, "cierra el micro por defecto");
  rig.mic = "";
});
test("hold/release: gramática y 16 kHz, solo manda audio mientras se mantiene, devuelve el texto", async () => {
  const { eng, log, feed } = rig();
  await eng.start();
  feed(); // fuera del botón: no llega al reconocedor
  assert.equal(log.fed, 0);
  assert.equal(eng.hold(), true);
  assert.equal(log.rate, 16000);
  assert.deepEqual(log.grammar, ["última vuelta", "[unk]"]);
  assert.equal(log.fed, 1, "pre-roll: el último trozo anterior al botón");
  feed(); feed();
  assert.equal(log.fed, 3);
  const texts = await eng.release();
  assert.deepEqual(texts, ["añade seis litros"]);
  assert.equal(log.removed, 1);
  feed();
  assert.equal(log.fed, 3, "tras soltar ya no se envía audio");
});
test("soltar sin haber hablado: devuelve vacío y libera el reconocedor (no se cuelga)", async () => {
  const { eng, log } = rig({ say: [] });
  await eng.start();
  eng.hold();
  const t0 = Date.now();
  assert.deepEqual(await eng.release(), []);
  assert.ok(Date.now() - t0 < 2500, "usa el tiempo máximo de espera");
  assert.equal(log.removed, 1);
});
test("release sin hold, hold doble y hold sin estar lista", async () => {
  const { eng } = rig();
  assert.equal(eng.hold(), false, "sin cargar");
  assert.deepEqual(await eng.release(), []);
  await eng.start();
  assert.equal(eng.hold(), true);
  assert.equal(eng.hold(), false, "ya está escuchando");
  await eng.release();
});
test("fallo al cargar el modelo → estado error y rechaza", async () => {
  const { eng, log } = rig({ fail: "modelo corrupto" });
  await assert.rejects(eng.start(), /modelo corrupto/);
  assert.equal(log.states.at(-1), "error");
  assert.equal(eng.isReady(), false);
});
test("stop libera micro, audio y modelo", async () => {
  const { eng, log } = rig();
  await eng.start();
  eng.stop();
  assert.equal(log.stopped >= 1 && log.closed === 1 && log.terminated === 1, true);
  assert.equal(eng.isReady(), false);
});
