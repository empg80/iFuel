import { test } from "node:test";
import assert from "node:assert/strict";
import { pitboardScale } from "../src/utils/fitScale.ts";

test("pitboardScale: 1280×800 se queda como está", () => assert.equal(pitboardScale(1280, 800), 1));
test("pitboardScale: monitores mayores amplían con el lado más justo", () => {
  assert.equal(pitboardScale(1920, 1080), 1.35);
  assert.equal(pitboardScale(1920, 1200), 1.5);
  assert.equal(pitboardScale(2560, 1440), 1.8);
});
test("pitboardScale: límites y datos raros", () => {
  assert.equal(pitboardScale(800, 480), 0.75);
  assert.equal(pitboardScale(7680, 4320), 2.5);
  assert.equal(pitboardScale(0, 0), 1);
  assert.equal(pitboardScale(NaN, 800), 1);
});
