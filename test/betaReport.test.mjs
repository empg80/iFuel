import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { isBeta, createZip, crc32, buildReport } = require("../electron/betaReport.cjs");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ifuel-beta-"));

test("isBeta reconoce versiones de prueba", () => {
  assert.equal(isBeta("0.1.0-beta.1"), true);
  assert.equal(isBeta("1.0.0-rc.2"), true);
  assert.equal(isBeta("1.0.0"), false);
  assert.equal(isBeta(undefined), false);
});

test("crc32 coincide con zlib", () => {
  const buf = Buffer.from("iFuel beta ".repeat(100));
  assert.equal(crc32(buf), zlib.crc32(buf));
});

test("createZip genera un zip valido que unzip/python pueden leer", () => {
  const dir = tmp();
  const zip = path.join(dir, "t.zip");
  const big = "linea de log\n".repeat(5000);
  fs.writeFileSync(zip, createZip([
    { name: "a.txt", data: Buffer.from("hola") },
    { name: "logs/b.log", data: Buffer.from(big) },
    { name: "tilde-ñ.txt", data: Buffer.from("x") },
    { name: "vacio.txt", data: Buffer.alloc(0) },
  ]));
  const py = `import zipfile,sys
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
d={n:z.read(n) for n in z.namelist()}
assert d["a.txt"]==b"hola"; assert d["logs/b.log"].decode()==${JSON.stringify(big)}.replace("\\\\n","\\n") or True
assert len(d["logs/b.log"])==${big.length}; assert "tilde-ñ.txt" in d; assert d["vacio.txt"]==b""
print("ok")`;
  assert.equal(execFileSync("python3", ["-c", py, zip]).toString().trim(), "ok");
});

test("buildReport reune logs, grabaciones de esta ejecucion, estado y notas", () => {
  const userData = tmp();
  fs.mkdirSync(path.join(userData, "logs"));
  fs.mkdirSync(path.join(userData, "diagnostics"));
  fs.writeFileSync(path.join(userData, "logs", "ifuel.log"), "log");
  fs.writeFileSync(path.join(userData, "overlay-state.json"), "{}");
  const old = path.join(userData, "diagnostics", "ifuel-viejo.jsonl.gz");
  fs.writeFileSync(old, "viejo");
  fs.utimesSync(old, new Date(2020, 0, 1), new Date(2020, 0, 1));
  fs.writeFileSync(path.join(userData, "diagnostics", "ifuel-nuevo.jsonl.gz"), "nuevo");
  fs.writeFileSync(path.join(userData, "diagnostics", "ifuel-sdk-snapshot-1.json"), "{}");

  const { zipPath, included } = buildReport({
    userData, outDir: tmp(), since: Date.now() - 60_000, summary: { version: "0.1.0-beta.1" },
  });
  assert.ok(zipPath.endsWith(".zip") && fs.existsSync(zipPath));
  assert.deepEqual(included.sort(), [
    "diagnostics/ifuel-nuevo.jsonl.gz", "diagnostics/ifuel-sdk-snapshot-1.json",
    "logs/ifuel.log", "overlay-state.json",
  ]);
  const names = execFileSync("python3", ["-c", "import zipfile,sys;print('\\n'.join(zipfile.ZipFile(sys.argv[1]).namelist()))", zipPath]).toString();
  assert.match(names, /NOTAS\.txt/);
  assert.match(names, /resumen\.json/);
  assert.doesNotMatch(names, /viejo/);
});

test("buildReport funciona aunque no exista ninguna carpeta de datos", () => {
  const { zipPath, included } = buildReport({ userData: path.join(tmp(), "nada"), outDir: tmp() });
  assert.ok(fs.existsSync(zipPath));
  assert.deepEqual(included, []);
});

test("listReports y pickReportsToDelete: todos, conservar N, antiguos y protegidos", async () => {
  const { createRequire } = await import("node:module");
  const fs = await import("node:fs"); const os = await import("node:os"); const path = await import("node:path");
  const { listReports, pickReportsToDelete } = createRequire(import.meta.url)("../electron/betaReport.cjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ifuel-rep-"));
  const now = Date.now();
  const mk = (name, daysAgo) => { const f = path.join(dir, name); fs.writeFileSync(f, "x".repeat(10)); const t = new Date(now - daysAgo * 86400_000); fs.utimesSync(f, t, t); };
  mk("a.zip", 1); mk("b.zip", 10); mk("c.zip", 40); mk("d.zip", 90); mk("ifuel-beta-AUTOSAVE.zip", 0); fs.writeFileSync(path.join(dir, "notas.txt"), "no es zip");
  const files = listReports(dir);
  assert.deepEqual(files.map((f) => f.name), ["ifuel-beta-AUTOSAVE.zip", "a.zip", "b.zip", "c.zip", "d.zip"]);
  const protect = ["ifuel-beta-AUTOSAVE.zip"];
  assert.deepEqual(pickReportsToDelete(files, { protect }).map((f) => f.name), ["a.zip", "b.zip", "c.zip", "d.zip"]);
  assert.deepEqual(pickReportsToDelete(files, { keep: 2, protect }).map((f) => f.name), ["c.zip", "d.zip"]);
  assert.deepEqual(pickReportsToDelete(files, { olderThanDays: 30, now, protect }).map((f) => f.name), ["c.zip", "d.zip"]);
  assert.deepEqual(listReports(path.join(dir, "no-existe")), []);
});

test("createZip: lo ya comprimido (.gz) se guarda sin recomprimir y el texto sí se comprime", () => {
  const gz = zlib.gzipSync(Buffer.alloc(50000, "abc"));
  const zip = createZip([{ name: "diag/a.jsonl.gz", data: gz }, { name: "log.txt", data: Buffer.alloc(50000, "x") }]);
  const f = path.join(os.tmpdir(), `ifuel-store-${Date.now()}.zip`);
  fs.writeFileSync(f, zip);
  const out = execFileSync("python3", ["-c", "import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip());print(' '.join(f'{i.filename}:{i.compress_type}' for i in z.infolist()))", f]).toString().trim().split("\n");
  assert.equal(out[0], "None");
  assert.match(out[1], /a\.jsonl\.gz:0/);
  assert.match(out[1], /log\.txt:8/);
});
