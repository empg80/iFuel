import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { micPermissionAllowed: ok } = require("../electron/voicePermission.cjs");
const base = { permission: "media", mediaTypes: ["audio"], voiceOn: true, fromApp: true };

test("solo audio, solo la app y solo con la voz activada", () => {
  assert.equal(ok(base), true);
  assert.equal(ok({ ...base, voiceOn: false }), false);
  assert.equal(ok({ ...base, fromApp: false }), false);
  assert.equal(ok({ ...base, mediaTypes: ["audio", "video"] }), false);
  assert.equal(ok({ ...base, mediaTypes: ["video"] }), false);
  assert.equal(ok({ ...base, mediaTypes: undefined, mediaType: "video" }), false);
  assert.equal(ok({ ...base, mediaTypes: undefined, mediaType: "audio" }), true);
});
test("cualquier otro permiso sigue denegado", () => {
  for (const permission of ["geolocation", "notifications", "clipboard-read", "midi", "usb", "camera"]) assert.equal(ok({ ...base, permission }), false, permission);
});
