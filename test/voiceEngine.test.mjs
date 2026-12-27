import { test } from "node:test";
import assert from "node:assert/strict";
import { createVoiceEngine } from "../src/engineer/voiceEngine.ts";

globalThis.URL.createObjectURL ??= () => "blob:x";
globalThis.URL.revokeObjectURL ??= () => {};

function rig({ say = ["añade seis litros"], fail = null, hangMic = false, hangModel = false, timeouts } = {}) {
  const log = { states: [], msgs: [], cleared: 0, clearedBeforeModel: null, fed: 0, grammar: null, rate: null, removed: 0, stopped: 0, terminated: 0, closed: 0, deviceIds: [] };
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
    createModel: async () => { log.clearedBeforeModel = log.cleared; if (hangModel) return new Promise(() => {}); if (fail) throw new Error(fail); return model; },
    clearCache: async () => { log.cleared++; },
    timeouts,
    AudioContextCtor: AC,
    mediaDevices: {
      getUserMedia: async (c) => { if (hangMic) return new Promise(() => {}); log.deviceIds.push(c.audio.deviceId?.exact ?? "default"); return { getAudioTracks: () => [track], getTracks: () => [track] }; },
      enumerateDevices: async () => [{ kind: "audioinput", label: "Micro USB Blue Yeti", deviceId: "yeti" }, { kind: "audioinput", label: "Realtek", deviceId: "default" }],
    },
  };
  const eng = createVoiceEngine({
    loadModelBytes: async () => new Uint8Array([1, 2, 3]),
    getGrammar: () => ["última vuelta", "[unk]"],
    getMicName: () => rig.mic ?? "",
    onState: (s) => { log.states.push(s.phase); log.msgs.push(s.message ?? null); },
  }, deps);
  const feed = () => processor.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(2048) } });
  return { eng, log, feed };
}

test("start: descarga, carga, abre el micro y queda lista", async () => {
  rig.mic = "";
  const { eng, log } = rig();
  await eng.start();
  assert.deepEqual(log.states, ["downloading", "loading", "loading", "ready"]);
  assert.deepEqual(log.msgs.slice(1, 3), ["modelo", "micrófono"], "cada etapa de la carga se indica");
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

test("limpia la caché de Vosk antes de cargar el modelo (si no, se acumulan ~60 MB por arranque)", async () => {
  const { eng, log } = rig();
  await eng.start();
  assert.equal(log.cleared, 1);
  assert.equal(log.clearedBeforeModel, 1);
});
test("modelo que no termina de cargar: error visible, no se queda en «Cargando»", async () => {
  const { eng, log } = rig({ hangModel: true, timeouts: { model: 30, mic: 30 } });
  await assert.rejects(eng.start(), /modelo/);
  assert.equal(log.states.at(-1), "error");
  assert.match(log.msgs.at(-1), /modelo de voz/);
  assert.equal(eng.isReady(), false);
});
test("micrófono que no responde: error visible y se libera el modelo", async () => {
  const { eng, log } = rig({ hangMic: true, timeouts: { model: 30, mic: 30 } });
  await assert.rejects(eng.start(), /micr/);
  assert.equal(log.states.at(-1), "error");
  assert.match(log.msgs.at(-1), /micrófono/);
  assert.equal(log.terminated, 1, "no deja el reconocedor cargado en memoria");
});
test("si el modelo falla con un mensaje propio, se muestra", async () => {
  const { eng, log } = rig({ fail: "boom" });
  await assert.rejects(eng.start(), /boom/);
  assert.equal(log.msgs.at(-1), "boom");
});

test("el error por tiempo agotado incluye el último paso que contó el worker", async () => {
  const diag = [];
  const states = [];
  const eng = createVoiceEngine({
    loadModelBytes: async () => new Uint8Array([1]), getGrammar: () => [], getMicName: () => "",
    onDiag: (l) => diag.push(l), onState: (s) => states.push(s),
  }, {
    clearCache: async () => {}, timeouts: { model: 40, mic: 30 },
    createModel: (_url, _onCreated, onDiag) => { onDiag("log: Syncing filesystem"); return new Promise(() => {}); }, // se queda colgado tras ese paso
  });
  await assert.rejects(eng.start(), /tardó demasiado/);
  assert.deepEqual(diag, ["log: Syncing filesystem"], "los mensajes del worker llegan a onDiag");
  assert.match(states.at(-1).message, /último paso: log: Syncing filesystem/);
});

test("level() devuelve el pico desde la última lectura y mics() lista entradas sin duplicados «Predeterminado»", async () => {
  rig.mic = "";
  const { eng, feed } = rig();
  await eng.start();
  assert.equal(eng.level(), 0);
  feed();
  assert.equal(eng.level(), 0, "silencio = 0");
  const m = await eng.mics();
  assert.deepEqual(m.list, ["Micro USB Blue Yeti", "Realtek"]);
});

test("varios release seguidos comparten el mismo resultado (no repiten «no te he entendido»)", async () => {
  rig.mic = "";
  const { eng } = rig();
  await eng.start();
  eng.hold();
  const [a, b, c] = await Promise.all([eng.release(), eng.release(), eng.release()]);
  assert.deepEqual(a, ["añade seis litros"]);
  assert.deepEqual(b, a);
  assert.deepEqual(c, a);
  assert.deepEqual(await eng.release(), [], "sin hold no hay nada");
});
