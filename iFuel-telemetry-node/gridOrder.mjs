// Orden de parrilla a partir de los resultados de clasificación de la sesión (YAML de iRacing).
// Devuelve Map<CarIdx, rango> (menor = más adelantado) o null si no hay resultados.
export function qualifyGridRanks(session) {
  const fromResults = (list) => {
    const rows = (Array.isArray(list) ? list : [])
      .filter((r) => r && Number.isFinite(Number(r.CarIdx)) && Number.isFinite(Number(r.Position)))
      .sort((a, b) => Number(a.Position) - Number(b.Position));
    return rows.length ? new Map(rows.map((r, i) => [Number(r.CarIdx), i])) : null;
  };
  const q = fromResults(session?.QualifyResultsInfo?.Results);
  if (q) return q;
  const sessions = session?.SessionInfo?.Sessions ?? [];
  for (let i = sessions.length - 1; i >= 0; i--) {
    if (/qual/i.test(sessions[i]?.SessionType ?? "")) {
      const r = fromResults(sessions[i].ResultsPositions);
      if (r) return r;
    }
  }
  return null;
}

// En la salida de carrera iRacing da CarIdxPosition solo a una parte del pelotón durante unos segundos
// (visto en Sebring: 40 → 13 → 18 → 40). Añade los coches en pista que faltan, tras el último con posición,
// ordenados por parrilla de clasificación (si la hay) o por progreso. `present` = Set de CarIdx ya incluidos.
// `candidates` = [{idx, totalProgress}] ya filtrados (en mundo, no pace car). Devuelve [{idx, pos, totalProgress}].
export function mergeMissingCars(present, candidates, maxPos, ranks = null) {
  const missing = candidates.filter((c) => !present.has(c.idx));
  missing.sort((a, b) => {
    const ra = ranks?.get(a.idx), rb = ranks?.get(b.idx);
    if (ra != null && rb != null) return ra - rb;
    if (ra != null) return -1;
    if (rb != null) return 1;
    return b.totalProgress - a.totalProgress;
  });
  return missing.map((c, i) => ({ idx: c.idx, pos: maxPos + 1 + i, totalProgress: c.totalProgress }));
}
