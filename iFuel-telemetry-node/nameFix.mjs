// nameFix.mjs
// iRacing escribe el YAML de sesión en Windows-1252, pero el módulo nativo de irsdk-node lo lee como UTF-8:
// cada vogal acentuada llega ya como U+FFFD y el dato original se pierde. No se puede recuperar con certeza,
// así que se repara por contexto (apellidos y nombres frecuentes) y lo que no se reconoce se muestra con "?".
const BAD = "�";

// Trozos frecuentes (se escriben con el carácter correcto; se buscan con U+FFFD en su lugar).
const FRAGMENTS = [
  "Jiménez", "Martínez", "García", "Gómez", "González", "Hernández", "Pérez", "Rodríguez", "López", "Sánchez",
  "Fernández", "Ramírez", "Díaz", "Núñez", "Muñoz", "Álvarez", "Álvaro", "Ángel", "Iván", "Andrés", "José", "María",
  "Sebastián", "Adrián", "Rubén", "Matías", "Jesús", "Raúl", "Víctor", "Héctor", "Tomás", "Moisés", "Josué", "Peña",
  "Castaño", "Ibáñez", "Domínguez", "Gutiérrez", "Márquez", "Vázquez", "Blázquez", "Benítez", "Giménez", "Suárez",
  "Ortíz", "Ortiz", "Muñiz", "Cañas", "Cañete", "Iglesias", "Lázaro", "Mínguez", "Jaén", "Alcázar", "Bermúdez",
  "João", "Gonçalves", "Conceição", "António", "Simões", "Magalhães", "André", "Fabrício", "Patrício", "Ramón",
  "François", "René", "Jérôme", "Hélène", "Frédéric", "Stéphane", "Rémi", "Thérèse", "Léo", "Noël", "Chloé",
  "Müller", "Schäfer", "Köhler", "Jürgen", "Günther", "Schröder", "Böhm", "Bär", "Dürr", "Fürst", "Hübner", "Löffler",
  "Törmänen", "Räikkönen", "Mäkinen", "Hämäläinen", "Kärkkäinen", "Häkkinen", "Östberg", "Åkesson", "Sørensen", "Møller",
  "Nuñez", "Nicolás", "Ángeles", "Raúl", "Sáez", "Pablo", "Julián", "Bastián", "Damián", "Fabián", "Cristián", "Joaquín",
  "Autódromo", "Autódromo", "São", "Nürburgring", "Montréal", "Mónaco", "Málaga", "Estoril", "Jarama", "Agustín", "Martín", "Marín", "Benjamín", "Efraín", "Rubén", "Belén", "Sofía", "Lucía", "Mía", "Tía", "Ríos",
];
const fold = (s) => s.normalize("NFC");
const isAccented = (ch) => ch !== ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
const RULES = FRAGMENTS.map((w) => {
  const word = fold(w);
  if (![...word].some(isAccented)) return null;
  const masked = [...word].map((ch) => (isAccented(ch) ? BAD : ch)).join("");
  return { masked, word, re: new RegExp(masked.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu") };
}).filter(Boolean);

/** Repara un texto con U+FFFD usando el diccionario; lo que quede roto se sustituye por "?". */
export function fixName(text) {
  if (typeof text !== "string" || !text.includes(BAD)) return text;
  let out = text;
  for (const { re, word } of RULES) {
    out = out.replace(re, (m) => {
      // conserva mayúsculas/minúsculas del original (iRacing a veces envía apellidos en mayúsculas)
      const letters = m.replaceAll(BAD, "");
      if (letters.length > 1 && letters === letters.toUpperCase()) return word.toUpperCase();
      return letters[0] === letters[0].toLowerCase() && letters[0] !== letters[0].toUpperCase() ? word.toLowerCase() : word;
    });
    if (!out.includes(BAD)) return out;
  }
  return out.replaceAll(BAD, "?");
}

/** Corrige in situ los nombres de los pilotos del YAML de sesión. */
export function fixSessionNames(session) {
  const w = session?.WeekendInfo;
  if (w) {
    for (const k of ["TrackDisplayName", "TrackDisplayShortName", "TrackConfigName", "TrackCity", "TrackCountry"]) {
      if (typeof w[k] === "string") w[k] = fixName(w[k]);
    }
  }
  const drivers = session?.DriverInfo?.Drivers;
  if (!Array.isArray(drivers)) return session;
  for (const d of drivers) {
    for (const k of ["UserName", "TeamName", "AbbrevName", "Initials"]) {
      if (typeof d?.[k] === "string") d[k] = fixName(d[k]);
    }
  }
  return session;
}
