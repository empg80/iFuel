import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { createJoystickService } = require("../electron/joystickService.cjs");

function fakeSdl(devices) {
  const joystick = new EventEmitter();
  joystick.devices = devices;
  joystick.opened = [];
  joystick.openDevice = (d) => {
    const inst = new EventEmitter();
    inst.device = d;
    inst.closed = false;
    inst.close = () => { inst.closed = true; };
    joystick.opened.push(inst);
    return inst;
  };
  return { joystick };
}
const wheel = { id: 1, name: "Simagic Alpha", guid: "gA", vendor: 1, product: 2 };

function setup(devs = [wheel]) {
  const sdl = fakeSdl(devs);
  const ev = [];
  const svc = createJoystickService({ loadSdl: () => sdl, onButton: (e) => ev.push(e) });
  return { sdl, ev, svc };
}

test("start abre los dispositivos y emite down/up", () => {
  const { sdl, ev, svc } = setup();
  assert.equal(svc.start().ok, true);
  const inst = sdl.joystick.opened[0];
  inst.emit("buttonDown", { button: 4 });
  inst.emit("buttonUp", { button: 4 });
  assert.deepEqual(ev.map((e) => [e.type, e.button, e.dev.guid, e.dev.name]), [["down", 4, "gA", "Simagic Alpha"], ["up", 4, "gA", "Simagic Alpha"]]);
});
test("down repetido sin up no duplica", () => {
  const { sdl, ev, svc } = setup(); svc.start();
  const inst = sdl.joystick.opened[0];
  inst.emit("buttonDown", { button: 1 }); inst.emit("buttonDown", { button: 1 });
  assert.equal(ev.length, 1);
});
test("deviceAdd abre el nuevo y deviceRemove suelta lo pulsado y cierra", () => {
  const { sdl, ev, svc } = setup([]); svc.start();
  const d2 = { id: 7, name: "Moza", guid: "gM" };
  sdl.joystick.devices = [d2];
  sdl.joystick.emit("deviceAdd", d2);
  const inst = sdl.joystick.opened[0];
  inst.emit("buttonDown", { button: 2 });
  assert.deepEqual(svc.devices()[0].pressed, [2]);
  sdl.joystick.emit("deviceRemove", d2);
  assert.deepEqual(ev.map((e) => e.type), ["down", "up"]);
  assert.equal(inst.closed, true);
  assert.equal(svc.devices().length, 0);
});
test("guid nulo: se usa vendor:product:nombre", () => {
  const { sdl, ev, svc } = setup([{ id: 2, name: "X", guid: null, vendor: 9, product: 8 }]); svc.start();
  sdl.joystick.opened[0].emit("buttonDown", { button: 0 });
  assert.equal(ev[0].dev.guid, "9:8:X");
});
test("loadSdl que lanza => ok:false sin lanzar", () => {
  const svc = createJoystickService({ loadSdl: () => { throw new Error("no dll"); }, onButton() {} });
  const r = svc.start();
  assert.equal(r.ok, false);
  assert.match(r.reason, /no dll/);
});
test("stop cierra todo y es idempotente; start doble no duplica", () => {
  const { sdl, svc } = setup(); svc.start(); svc.start();
  assert.equal(sdl.joystick.opened.length, 1);
  svc.stop(); svc.stop();
  assert.equal(sdl.joystick.opened[0].closed, true);
  assert.equal(svc.devices().length, 0);
});
