import { test } from "node:test";
import assert from "node:assert/strict";
import { beginEngineerSpeech, isEngineerSpeaking } from "../src/engineer/speakingStatus.ts";

test("hablando: cuenta frases en curso y cada fin es idempotente", () => {
  assert.equal(isEngineerSpeaking(), false);
  const a = beginEngineerSpeech();
  const b = beginEngineerSpeech(); // una frase interrumpe a la anterior: sigue hablando hasta que acaben las dos
  assert.equal(isEngineerSpeaking(), true);
  a(); a();
  assert.equal(isEngineerSpeaking(), true);
  b();
  assert.equal(isEngineerSpeaking(), false);
});
