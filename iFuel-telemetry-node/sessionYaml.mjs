// sessionYaml.mjs
// iRacing escribe el YAML de sesión sin comillas y con los nombres de los pilotos tal cual. Un nombre que, una vez
// decodificado, empieza por "?" (p. ej. "? ??" para un nombre en caracteres no latinos) rompe el YAML ("bad indentation of a
// mapping entry") y irsdk-node devuelve null: sin datos de sesión no hay standings, pilotos ni nada durante TODA la sesión.
// Este respaldo reintenta con los valores "peligrosos" entrecomillados.
import yaml from "js-yaml";

// Valores que un YAML sin comillas no admite al empezar así (indicadores) o con ": " / " #" dentro.
const RISKY_START = /^[?:,#&*!|>%@`]|^-(?:\s|$)/;
const RISKY_INSIDE = /:\s|\s#/;
const LINE = /^(\s*(?:-\s+)?[A-Za-z_][\w ]*:)[ \t]+(\S.*)$/;

/** Entrecomilla los valores de una línea `clave: valor` que romperían el YAML; el resto queda igual. */
export function quoteRiskyLine(line) {
  const m = LINE.exec(line);
  if (!m) return line;
  const value = m[2].replace(/\s+$/, "");
  if (/^["']/.test(value) || /^[\[{]/.test(value)) return line;
  if (!RISKY_START.test(value) && !RISKY_INSIDE.test(value)) return line;
  return `${m[1]} '${value.replaceAll("'", "''")}'`;
}

/** Parsea el YAML de sesión en bruto con el respaldo de entrecomillado; null si tampoco así se puede. */
export function parseSessionYamlSafe(raw) {
  if (typeof raw !== "string" || raw.length === 0) return null;
  const fixed = raw.replaceAll(": ,", ": 0,").split("\n").map(quoteRiskyLine).join("\n");
  try {
    const out = yaml.load(fixed);
    return out && typeof out === "object" ? out : null;
  } catch {
    return null;
  }
}

/** Obtiene los datos de sesión del SDK; si el parseo normal falla, reintenta con el YAML en bruto reparado. */
export function readSessionData(sdk) {
  const normal = sdk.getSessionData();
  if (normal) return normal;
  try {
    const raw = sdk._sdk?.getSessionData?.(); // módulo nativo de irsdk-node: texto YAML sin parsear
    return parseSessionYamlSafe(raw);
  } catch {
    return null;
  }
}
