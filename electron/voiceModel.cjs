// Modelo de voz en español para Vosk: se descarga el .zip oficial una vez, se convierte al formato
// que lee vosk-browser (.tar.gz con carpeta model/) y se guarda en userData.
const fs = require("node:fs");
const path = require("node:path");
const { unzipSync, gzipSync } = require("fflate");

const enc = new TextEncoder();

function tarHeader(name, size, type) {
  const h = new Uint8Array(512);
  const put = (s, off, len) => h.set(enc.encode(s).subarray(0, len), off);
  let prefix = "";
  if (enc.encode(name).length > 100) { // ustar: partir en prefijo + nombre en una barra
    const i = name.lastIndexOf("/", name.length - 2);
    if (i <= 0 || enc.encode(name.slice(i + 1)).length > 100 || enc.encode(name.slice(0, i)).length > 155) throw new Error("ruta demasiado larga en el modelo: " + name);
    prefix = name.slice(0, i); name = name.slice(i + 1);
  }
  put(name, 0, 100);
  put((type === "5" ? "0000755" : "0000644") + "\0", 100, 8);
  put("0000000\0", 108, 8); put("0000000\0", 116, 8);
  put(size.toString(8).padStart(11, "0") + "\0", 124, 12);
  put("00000000000\0", 136, 12);
  put("        ", 148, 8);
  put(type, 156, 1);
  put("ustar\0" + "00", 257, 8);
  put(prefix, 345, 155);
  let sum = 0; for (let i = 0; i < 512; i++) sum += h[i];
  put(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8);
  return h;
}

function zipToVoskTarGz(zip) {
  const files = unzipSync(zip); // lanza si no es un zip válido
  const entries = new Map(); // ruta dentro de model/ -> datos | null (directorio)
  for (const [full, data] of Object.entries(files)) {
    const parts = full.split("/").filter(Boolean);
    if (parts.length < 2) continue; // ficheros sueltos fuera de la carpeta raíz
    const rel = parts.slice(1).join("/");
    if (full.endsWith("/")) { entries.set(rel + "/", null); continue; }
    for (let i = 1; i < parts.length - 1; i++) entries.set(parts.slice(1, i + 1).join("/") + "/", null);
    entries.set(rel, data);
  }
  if (!entries.has("am/final.mdl")) throw new Error("El modelo descargado no es válido (falta am/final.mdl)");
  entries.set("", null);
  const chunks = [];
  const names = [...entries.keys()].sort();
  for (const rel of names) {
    const data = entries.get(rel);
    const name = rel === "" ? "model/" : `model/${rel}`;
    if (data === null) { chunks.push(tarHeader(name, 0, "5")); continue; }
    chunks.push(tarHeader(name, data.length, "0"), data);
    const pad = (512 - (data.length % 512)) % 512;
    if (pad) chunks.push(new Uint8Array(pad));
  }
  chunks.push(new Uint8Array(1024));
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const tar = new Uint8Array(total);
  let off = 0; for (const c of chunks) { tar.set(c, off); off += c.length; }
  return gzipSync(tar, { level: 6 });
}

function createVoiceModelManager({ dir, url, fetchFn = globalThis.fetch, onStatus = () => {} }) {
  const base = path.basename(new URL(url).pathname).replace(/\.zip$/i, "") || "model";
  const file = path.join(dir, `${base}.tar.gz`);
  let pending = null;

  async function download() {
    const res = await fetchFn(url);
    if (!res.ok) throw new Error(`Descarga del modelo fallida (HTTP ${res.status})`);
    const total = Number(res.headers.get("content-length")) || 0;
    const reader = res.body.getReader();
    const parts = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length;
      onStatus({ state: "downloading", pct: total ? Math.min(99, Math.round((got / total) * 100)) : 0 });
    }
    if (total && got !== total) throw new Error(`Descarga incompleta (${got} de ${total} bytes)`);
    const zip = new Uint8Array(got); let o = 0; for (const p of parts) { zip.set(p, o); o += p.length; }
    return zip;
  }

  async function ensure() {
    if (fs.existsSync(file)) { onStatus({ state: "ready" }); return file; }
    if (pending) return pending;
    pending = (async () => {
      const tmp = file + ".tmp";
      try {
        fs.mkdirSync(dir, { recursive: true });
        onStatus({ state: "downloading", pct: 0 });
        const zip = await download();
        onStatus({ state: "preparing" });
        fs.writeFileSync(tmp, zipToVoskTarGz(zip));
        fs.renameSync(tmp, file);
        onStatus({ state: "ready" });
        return file;
      } catch (err) {
        try { fs.rmSync(tmp, { force: true }); } catch { /* sin fichero temporal */ }
        onStatus({ state: "error", message: err.message });
        throw err;
      } finally { pending = null; }
    })();
    return pending;
  }

  return { ensure, read: () => fs.readFileSync(file), file };
}

module.exports = { zipToVoskTarGz, createVoiceModelManager };
