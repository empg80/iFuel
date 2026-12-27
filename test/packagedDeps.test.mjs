import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// El servidor de telemetría se empaqueta con su node_modules, pero irsdk-node arrastra node-gyp (solo sirve para compilar al instalar):
// 80 paquetes y 15 MB con varias vulnerabilidades de herramientas de compilación. Se excluyen del paquete; este test comprueba que
// la lista de exclusión es exactamente lo que solo cuelga de node-gyp (si cambia el lockfile, hay que regenerarla).
const rd = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const lock = rd("../iFuel-telemetry-node/package-lock.json").packages;
const pkg = rd("../package.json");

function closure(skip) {
  const seen = new Set();
  const visit = (name) => {
    if (skip.has(name) || seen.has(name)) return;
    const e = lock[`node_modules/${name}`] ?? [...Object.entries(lock)].find(([k]) => k.endsWith(`/node_modules/${name}`))?.[1];
    if (!e) return;
    seen.add(name);
    for (const d of Object.keys({ ...e.dependencies, ...e.optionalDependencies })) visit(d);
  };
  for (const d of Object.keys(lock[""].dependencies)) visit(d);
  return seen;
}

test("la lista excluida del paquete es lo que solo depende de node-gyp", () => {
  const full = closure(new Set()), keep = closure(new Set(["node-gyp"]));
  const expected = [...full].filter((n) => !keep.has(n)).sort();
  const filter = pkg.build.extraResources.find((r) => r.from === "iFuel-telemetry-node").filter;
  const got = filter.filter((f) => f.startsWith("!node_modules/")).map((f) => f.slice("!node_modules/".length, -3)).sort();
  assert.deepEqual(got, expected);
  for (const must of ["ws", "js-yaml", "irsdk-node", "@irsdk-node/native", "node-gyp-build", "bindings"]) assert.ok(keep.has(must), `${must} debe empaquetarse`);
});

test("tar (solo de los scripts de instalación de sdl) no va al asar", () => {
  assert.ok(pkg.build.files.includes("!node_modules/tar/**"));
});
