/** Licencia y Safety Rating de un piloto a partir de DriverInfo ("A 3.45", LicColor = 0xRRGGBB). */
export function parseLicense(driver) {
  const raw = typeof driver?.LicString === "string" ? driver.LicString.trim() : "";
  const m = /^([A-Za-z]+)\s+(\d+(?:[.,]\d+)?)/.exec(raw);
  const sr = m ? Number(m[2].replace(",", ".")) : null;
  const cls = m ? m[1].toUpperCase() : null;
  const c = Number(driver?.LicColor);
  const color = Number.isFinite(c) && c > 0 ? `#${(c & 0xffffff).toString(16).padStart(6, "0")}` : null;
  return {
    licClass: cls,
    safetyRating: sr != null && Number.isFinite(sr) && sr >= 0 && sr <= 9.99 ? sr : null,
    licColor: color,
  };
}
