import { test } from "node:test";
import assert from "node:assert/strict";
import yaml from "js-yaml";
import { quoteRiskyLine, parseSessionYamlSafe, readSessionData } from "../sessionYaml.mjs";

const RAW = `---
WeekendInfo:
 TrackName: spielberg gp
 TrackLength: 4.2834 km
DriverInfo:
 DriverCarIdx: 1
 Drivers:
 - CarIdx: 0
   UserName: Kike Palacios
   AbbrevName: Palacios, K
   Initials: KP
 - CarIdx: 35
   UserName: ? ??
   AbbrevName: 大永, �
   Initials: ??
   TeamName: Equipo: Rojo # 1
   CarNumber: "7"
SessionInfo:
 Sessions:
 - SessionNum: 0
   SessionType: Race
...
`;

test("el YAML con un nombre que empieza por '?' falla sin el respaldo (el fallo real de la beta.74)", () => {
  assert.throws(() => yaml.load(RAW), /bad indentation/);
});

test("el respaldo entrecomilla los valores peligrosos y conserva el resto", () => {
  const s = parseSessionYamlSafe(RAW);
  assert.equal(s.WeekendInfo.TrackName, "spielberg gp");
  assert.equal(s.DriverInfo.Drivers[0].UserName, "Kike Palacios");
  assert.equal(s.DriverInfo.Drivers[1].UserName, "? ??");
  assert.equal(s.DriverInfo.Drivers[1].TeamName, "Equipo: Rojo # 1");
  assert.equal(s.DriverInfo.Drivers[1].CarNumber, "7");
  assert.equal(s.SessionInfo.Sessions[0].SessionType, "Race");
});

test("no toca números, listas ni valores ya entrecomillados", () => {
  assert.equal(quoteRiskyLine("   Offset: -0.5"), "   Offset: -0.5");
  assert.equal(quoteRiskyLine(" Flags: [1, 2]"), " Flags: [1, 2]");
  assert.equal(quoteRiskyLine("   CarNumber: \"7\""), "   CarNumber: \"7\"");
  assert.equal(quoteRiskyLine("   UserName: ? ??"), "   UserName: '? ??'");
  assert.equal(quoteRiskyLine(" - CarIdx: 3"), " - CarIdx: 3");
});

test("readSessionData usa el parseo normal y, si da null, el YAML en bruto reparado", () => {
  assert.deepEqual(readSessionData({ getSessionData: () => ({ ok: 1 }) }), { ok: 1 });
  const sdk = { getSessionData: () => null, _sdk: { getSessionData: () => RAW } };
  assert.equal(readSessionData(sdk).DriverInfo.Drivers[1].UserName, "? ??");
  assert.equal(readSessionData({ getSessionData: () => null }), null);
});
