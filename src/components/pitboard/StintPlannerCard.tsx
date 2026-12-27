import React, { useEffect, useState } from "react";
import type { IfuelState } from "../../useIfuelWebSocket";
import { planStints } from "../../utils/stintPlan";
import { clockStr, lapStr } from "./fmt";
import { parseHistory, carsOf, tracksOf, type HistoryEntry } from "../../utils/historyEntries";
import { TeamPlannerCard } from "./TeamPlannerCard";
import { parseSaved, addStrategy, duplicateStrategy, removeStrategy, summarize, toText, PLANNER_KEYS, type SavedStrategy, type PlannerValues } from "../../utils/savedStrategies";
import { useFixedPlan, setFixedPlan, stepMultiple, type FixedPlan } from "../../utils/fixedPlan";

type Key = "durationMin" | "tankL" | "lapS" | "fuelPerLap" | "pitLossS" | "marginLaps" | "drivers" | "driverChangeS" | "maxDriveMin" | "maxTotalMin" | "yellowPct";
const KEY = "ifuel-stint-planner";
const FIELDS: { k: Key; label: string; unit: string; step: number; min: number; max: number; digits: number; zero?: string }[] = [
  { k: "durationMin", label: "Duración", unit: "min", step: 5, min: 5, max: 1440, digits: 0 },
  { k: "tankL", label: "Depósito", unit: "L", step: 1, min: 5, max: 300, digits: 0 },
  { k: "lapS", label: "Ritmo", unit: "s/v", step: 0.5, min: 30, max: 600, digits: 1 },
  { k: "fuelPerLap", label: "Consumo", unit: "L/v", step: 0.05, min: 0.2, max: 30, digits: 2 },
  { k: "pitLossS", label: "Pérdida en boxes", unit: "s", step: 1, min: 0, max: 180, digits: 0 },
  { k: "marginLaps", label: "Margen", unit: "v", step: 0.25, min: 0, max: 5, digits: 2 },
  { k: "drivers", label: "Pilotos", unit: "", step: 1, min: 1, max: 6, digits: 0 },
  { k: "driverChangeS", label: "Cambio de piloto", unit: "s", step: 5, min: 0, max: 180, digits: 0 },
  { k: "maxDriveMin", label: "Máx. por stint", unit: "min", step: 10, min: 0, max: 360, digits: 0, zero: "sin límite" },
  { k: "maxTotalMin", label: "Máx. por piloto", unit: "min", step: 30, min: 0, max: 1440, digits: 0, zero: "sin límite" },
  { k: "yellowPct", label: "Amarillas previstas", unit: "% carrera", step: 5, min: 0, max: 50, digits: 0 },
];
const load = (): Partial<Record<Key, number>> => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { return {}; }
};

const SAVED_KEY = "ifuel-planner-saved";
const readSaved = (): SavedStrategy[] => { try { return parseSaved(localStorage.getItem(SAVED_KEY)); } catch { return []; } };

const SRC_KEY = "ifuel-planner-source";
const readSrc = (): { car: string; track: string } | null => {
  try { const v = JSON.parse(localStorage.getItem(SRC_KEY) ?? "null"); return v && typeof v.car === "string" && typeof v.track === "string" ? v : null; } catch { return null; }
};

/** Planificador de stints: valores automáticos desde la telemetría; los que toques se recuerdan. */
export const StintPlannerCard: React.FC<{ state: IfuelState | null }> = ({ state }) => {
  const [ov, setOv] = useState<Partial<Record<Key, number>>>(load);
  const fixed = useFixedPlan();
  // Datos guardados por coche y circuito (trackHistory.json): permiten planificar sin iRacing o para otra combinación
  const [hist, setHist] = useState<HistoryEntry[]>([]);
  const [src, setSrcState] = useState<{ car: string; track: string } | null>(readSrc);
  const liveKey = state?.trackName ?? null;
  useEffect(() => {
    let off = false;
    void Promise.resolve(window.ifuelOverlay?.historyList?.()).then((raw) => { if (!off) setHist(parseHistory(raw)); }).catch(() => {});
    return () => { off = true; };
  }, [state?.sessionKey]);
  const cars = carsOf(hist);
  // Sin sesión en vivo y sin elección guardada: se parte de lo más reciente
  const effSrc = src ?? (!liveKey && hist.length ? { car: hist[0].carKey, track: hist[0].key } : null);
  const entry = effSrc ? hist.find((e) => e.key === effSrc.track && e.carKey === effSrc.car) ?? null : null;
  const setSrc = (next: { car: string; track: string } | null) => {
    setSrcState(next);
    try { if (next) localStorage.setItem(SRC_KEY, JSON.stringify(next)); else localStorage.removeItem(SRC_KEY); } catch { /* en memoria */ }
    // los valores tocados a mano eran de la combinación anterior
    setOv((cur) => {
      const n = { ...cur }; for (const k of ["tankL", "lapS", "fuelPerLap", "pitLossS"] as Key[]) delete n[k];
      try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* en memoria */ }
      return n;
    });
  };
  // La duración manual es de una sesión: al cambiar de sesión vuelve a automático (antes un 41 tocado una vez se quedaba para siempre)
  const sessionKey = state?.sessionKey ?? null;
  useEffect(() => {
    if (!sessionKey) return;
    try {
      const prev = localStorage.getItem(KEY + "-session");
      if (prev !== sessionKey) {
        localStorage.setItem(KEY + "-session", sessionKey);
        setOv((cur) => {
          if (cur.durationMin == null) return cur;
          const next = { ...cur };
          delete next.durationMin;
          try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* en memoria */ }
          return next;
        });
      }
    } catch { /* sin almacenamiento */ }
  }, [sessionKey]);
  const t = state?.sessionTimeRemain;
  const total = state?.sessionTimeTotal;
  // Duración de la carrera = tiempo total de la sesión (45 min), no lo que queda ahora (en la salida marcaba 41 y bajaba)
  const durationAuto = total != null && total > 600 && total < 90000 ? Math.round(total / 60)
    : t != null && t > 600 && t < 90000 ? Math.round(t / 60) : 180;
  const live: Record<Key, number | null> = {
    durationMin: durationAuto,
    tankL: state?.fuelCapacity ?? state?.fuelMax ?? 60,
    lapS: state?.lapTime ?? (state?.myBestLapTime ? state.myBestLapTime * 1.01 : null),
    fuelPerLap: state?.fuelAvg ?? state?.trackHistory?.fuelPerLap ?? null,
    pitLossS: state?.pitClearAir?.pitLossSeconds != null ? Math.round(state.pitClearAir.pitLossSeconds) : 38,
    marginLaps: 1,
    drivers: 1, driverChangeS: 30, maxDriveMin: 0, maxTotalMin: 0, yellowPct: 0,
  };
  // con una combinación guardada elegida, sus datos mandan sobre la sesión en vivo (y los que falten caen al valor en vivo)
  const auto: Record<Key, number | null> = entry
    ? { ...live, tankL: entry.tankL ?? live.tankL, lapS: entry.lapS ?? live.lapS, fuelPerLap: entry.fuelPerLap ?? live.fuelPerLap, pitLossS: entry.pitLossS ?? live.pitLossS }
    : live;
  const val = (k: Key) => ov[k] ?? auto[k];
  const set = (k: Key, v: number | null) => {
    const next = { ...ov };
    if (v == null) delete next[k]; else next[k] = v;
    setOv(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* en memoria */ }
  };
  const plan = planStints({
    durationS: (val("durationMin") ?? 0) * 60, tankL: val("tankL") ?? 0, lapS: val("lapS") ?? 0,
    fuelPerLap: val("fuelPerLap") ?? 0, pitLossS: val("pitLossS") ?? 0, marginLaps: val("marginLaps") ?? 0,
    drivers: val("drivers") ?? 1, driverChangeS: val("driverChangeS") ?? 0, maxDriveS: (val("maxDriveMin") ?? 0) * 60,
    maxTotalS: (val("maxTotalMin") ?? 0) * 60, yellowPct: val("yellowPct") ?? 0,
  });
  const curLap = state?.lapNumber ?? 0;
  const fixNow = () => {
    if (!plan) return;
    const next: FixedPlan = {
      stops: plan.stints.filter((x) => x.refuelL != null).map((x) => ({ lap: x.fromLap + x.laps - 1, refuelL: Math.round(x.refuelL ?? 0) })),
      totalLaps: plan.totalLaps, fuelPerLap: val("fuelPerLap") ?? 0, tankL: val("tankL") ?? 0, label: state?.trackName ?? "",
    };
    setFixedPlan(next);
  };
  const editStop = (i: number, patch: { lap?: number; refuelL?: number }) => {
    if (!fixed) return;
    const stops = fixed.stops.map((x, k) => (k === i ? { ...x, ...patch, lap: Math.max(1, patch.lap ?? x.lap) } : x));
    setFixedPlan({ ...fixed, stops });
  };
  // Estrategias con nombre: guardar lo que se ve ahora, recuperarlo, duplicarlo, compararlo y copiarlo como texto
  const [saved, setSavedState] = useState<SavedStrategy[]>(readSaved);
  const [name, setName] = useState("");
  const [cmp, setCmp] = useState<string[]>([]);
  const [copied, setCopied] = useState<string | null>(null);
  const persist = (next: SavedStrategy[]) => {
    setSavedState(next);
    try { localStorage.setItem(SAVED_KEY, JSON.stringify(next)); } catch { /* en memoria */ }
  };
  const current = (): PlannerValues | null => {
    const v = {} as PlannerValues;
    for (const k of PLANNER_KEYS) { const x = val(k); if (x == null || !Number.isFinite(x)) return null; v[k] = x; }
    return v;
  };
  const carName = entry?.car ?? "";
  const trackName = entry?.track ?? state?.trackName ?? "";
  const saveNow = () => {
    const v = current();
    if (!v) return;
    persist(addStrategy(saved, name || `${trackName || "Estrategia"} ${new Date().toLocaleDateString("es-ES")}`, carName, trackName, v));
    setName("");
  };
  const load1 = (st: SavedStrategy) => { setOv({ ...st.values }); try { localStorage.setItem(KEY, JSON.stringify(st.values)); } catch { /* en memoria */ } };
  const copyText = (st: SavedStrategy) => {
    void navigator.clipboard?.writeText(toText(st)).then(() => { setCopied(st.id); setTimeout(() => setCopied(null), 1500); }).catch(() => {});
  };
  const toggleCmp = (id: string) => setCmp((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id].slice(-2)));
  const cmpList = cmp.map((id) => saved.find((x) => x.id === id)).filter((x): x is SavedStrategy => !!x);
  const multi = (val("drivers") ?? 1) > 1;
  // Vista resumida en carrera: stint actual, vueltas hasta la parada, repostaje y piloto
  const inRace = !!state?.raceRunning;
  const nowStint = plan && inRace && curLap > 0 ? plan.stints.find((st) => curLap >= st.fromLap && curLap < st.fromLap + st.laps) ?? null : null;
  const lapsLeft = nowStint ? nowStint.fromLap + nowStint.laps - curLap : 0;

  return (
    <div className="pb-panel pb-planner">
      {hist.length > 0 && (
        <div className="pb-planner__src">
          <label>
            <span className="pb-lbl">Coche</span>
            <select value={effSrc?.car ?? ""} onChange={(e) => { const c = e.target.value; if (!c) return setSrc(null); const t = tracksOf(hist, c)[0]; if (t) setSrc({ car: c, track: t.key }); }}>
              {liveKey && <option value="">Sesión en vivo</option>}
              {cars.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
            </select>
          </label>
          {effSrc && (
            <label>
              <span className="pb-lbl">Circuito</span>
              <select value={effSrc.track} onChange={(e) => setSrc({ car: effSrc.car, track: e.target.value })}>
                {tracksOf(hist, effSrc.car).map((e) => <option key={e.key} value={e.key}>{e.track}</option>)}
              </select>
            </label>
          )}
          {entry && <small className="pb-planner__srcinfo">Datos guardados{entry.laps ? ` · ${entry.laps} vueltas medidas` : " · ritmo estimado de tu mejor vuelta"}</small>}
        </div>
      )}
      <div className="pb-planner__fields">
        {FIELDS.map((f) => {
          const v = val(f.k);
          const isOv = ov[f.k] != null;
          return (
            <div key={f.k} className="pb-planner__f">
              <span className="pb-lbl">{f.label}{isOv ? "" : " · auto"}</span>
              <div>
                <button type="button" onClick={() => set(f.k, f.k === "durationMin" ? stepMultiple(v ?? f.min, -1, f.step, f.min, f.max) : Math.max(f.min, +((v ?? f.min) - f.step).toFixed(2)))} aria-label={`Menos ${f.label}`}>−</button>
                <b className="pb-num">{v == null ? "–" : f.k === "lapS" ? lapStr(v) : v === 0 && f.zero ? f.zero : v.toFixed(f.digits)}<small> {f.k === "lapS" || (v === 0 && f.zero) ? "" : f.unit}</small></b>
                <button type="button" onClick={() => set(f.k, f.k === "durationMin" ? stepMultiple(v ?? f.min, 1, f.step, f.min, f.max) : Math.min(f.max, +((v ?? f.min) + f.step).toFixed(2)))} aria-label={`Más ${f.label}`}>+</button>
                {isOv && <button type="button" className="pb-planner__auto" onClick={() => set(f.k, null)} title="Volver al valor automático">auto</button>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="pb-planner__saved">
        <div className="pb-planner__savenew">
          <input type="text" value={name} maxLength={60} placeholder="Nombre de la estrategia" aria-label="Nombre de la estrategia" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") saveNow(); }} />
          <button type="button" className="is-primary" onClick={saveNow} disabled={!plan}>Guardar estrategia</button>
        </div>
        {saved.length > 0 && (
          <ul className="pb-planner__list">
            {saved.map((st) => {
              const sm = summarize(st.values);
              return (
                <li key={st.id}>
                  <label title="Elige dos para compararlas"><input type="checkbox" checked={cmp.includes(st.id)} onChange={() => toggleCmp(st.id)} /> <b>{st.name}</b></label>
                  <small>{[st.car, st.track].filter(Boolean).join(" · ")}{sm ? ` · ${sm.stops} paradas · ${sm.totalLaps} v` : " · sin plan"}</small>
                  <span>
                    <button type="button" onClick={() => load1(st)}>Cargar</button>
                    <button type="button" onClick={() => persist(duplicateStrategy(saved, st.id))}>Duplicar</button>
                    <button type="button" onClick={() => copyText(st)}>{copied === st.id ? "Copiado" : "Copiar texto"}</button>
                    <button type="button" onClick={() => { persist(removeStrategy(saved, st.id)); setCmp((c) => c.filter((x) => x !== st.id)); }}>Borrar</button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {cmpList.length === 2 && (() => {
          const [a, b] = cmpList.map((x) => summarize(x.values));
          const row = (label: string, f: (m: NonNullable<typeof a>) => string) => <tr><th>{label}</th><td>{a ? f(a) : "–"}</td><td>{b ? f(b) : "–"}</td></tr>;
          const dp = a && b ? b.pitTimeS - a.pitTimeS : null;
          return (
            <table className="pb-planner__tbl pb-planner__cmp">
              <thead><tr><th></th><th>{cmpList[0].name}</th><th>{cmpList[1].name}</th></tr></thead>
              <tbody>
                {row("Vueltas", (m) => String(m.totalLaps))}
                {row("Paradas", (m) => String(m.stops))}
                {row("Stint máx.", (m) => `${m.maxStintLaps} v`)}
                {row("Combustible", (m) => `${Math.round(m.totalFuelL)} L`)}
                {row("Tiempo en boxes", (m) => `${Math.round(m.pitTimeS)} s`)}
              </tbody>
              {dp != null && <tfoot><tr><td colSpan={3}>{dp === 0 ? "Mismo tiempo en boxes." : `${dp > 0 ? cmpList[0].name : cmpList[1].name} pierde ${Math.abs(Math.round(dp))} s menos en boxes.`}</td></tr></tfoot>}
            </table>
          );
        })()}
      </div>
      {!plan ? (
        <div className="pb-planner__empty">Faltan datos (consumo o ritmo): da unas vueltas o ajústalos a mano.</div>
      ) : (
        <>
          {nowStint && (
            <div className="pb-planner__now" role="status">
              <span className="pb-lbl">Ahora · stint {nowStint.n}/{plan.stints.length}</span>
              <b>{nowStint.endTimeS != null ? <>Parada en V{nowStint.fromLap + nowStint.laps - 1}{" "}<small>({lapsLeft} v · {clockStr(nowStint.endTimeS)})</small></> : <>Hasta la meta <small>({lapsLeft} v)</small></>}</b>
              {nowStint.refuelL != null && <span>Repostar <b>{Math.round(nowStint.refuelL)} L</b></span>}
              {multi && <span>Piloto <b>P{nowStint.driver + 1}</b>{plan.stints[nowStint.n] ? <> → P{plan.stints[nowStint.n].driver + 1}</> : null}</span>}
            </div>
          )}
          {plan.warnings.map((w) => <div key={w} className="pb-planner__warn">{w}</div>)}
          <div className="pb-planner__kpis">
            <div className="pb-kpi"><small>Vueltas</small><b className="pb-num">{plan.totalLaps}</b></div>
            <div className="pb-kpi"><small>Paradas</small><b className="pb-num">{plan.stops}</b></div>
            <div className="pb-kpi"><small>Stint máx.</small><b className="pb-num">{plan.maxStintLaps} v</b></div>
            <div className="pb-kpi"><small>Combustible</small><b className="pb-num">{Math.round(plan.totalFuelL)} L</b></div>
          </div>
          <div className="pb-planner__bar">
            {plan.stints.map((s) => (
              <React.Fragment key={s.n}>
                <div className={s.n % 2 ? "a" : "b"} style={{ flex: s.laps }}>S{s.n} · {s.laps} v</div>
                {s.refuelL != null && <i />}
              </React.Fragment>
            ))}
          </div>
          <div className="pb-planner__fix">
            {fixed ? (
              <>
                <span>Plan fijado{fixed.label ? ` · ${fixed.label}` : ""}: se ve en Estrategia durante la carrera.</span>
                <button type="button" onClick={() => fixNow()}>Volver a fijar con estos datos</button>
                <button type="button" onClick={() => setFixedPlan(null)}>Quitar plan</button>
              </>
            ) : (
              <>
                <span>Calcula con tus muestras y fija el plan: Estrategia lo mostrará en carrera.</span>
                <button type="button" className="is-primary" onClick={() => fixNow()}>Fijar plan</button>
              </>
            )}
          </div>
          {fixed && fixed.stops.length > 0 && (
            <table className="pb-planner__tbl pb-planner__tbl--fixed">
              <thead><tr><th>Parada</th><th>Entrar al acabar vuelta</th><th>Repostar</th></tr></thead>
              <tbody>
                {fixed.stops.map((st, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td><button type="button" onClick={() => editStop(i, { lap: st.lap - 1 })}>−</button> <b>V{st.lap}</b> <button type="button" onClick={() => editStop(i, { lap: st.lap + 1 })}>+</button></td>
                    <td><button type="button" onClick={() => editStop(i, { refuelL: Math.max(0, Math.round((st.refuelL ?? 0) - 1)) })}>−</button> <b>{st.refuelL != null ? `${Math.round(st.refuelL)} L` : "—"}</b> <button type="button" onClick={() => editStop(i, { refuelL: Math.min(fixed.tankL, Math.round((st.refuelL ?? 0) + 1)) })}>+</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <table className="pb-planner__tbl">
            <thead><tr><th>Stint</th>{multi && <th>Piloto</th>}<th>Vueltas</th><th>Desde</th><th>Parada a</th><th>Repostar</th></tr></thead>
            <tbody>
              {plan.stints.map((s) => (
                <tr key={s.n} className={curLap >= s.fromLap && curLap < s.fromLap + s.laps ? "is-now" : ""}>
                  <td>{s.n}</td>{multi && <td>P{s.driver + 1} · {Math.round(s.driveS / 60)} min</td>}<td>{s.laps}</td><td>V{s.fromLap}</td>
                  <td>{s.endTimeS != null ? clockStr(s.endTimeS) : "meta"}</td>
                  <td>{s.refuelL != null ? `${Math.round(s.refuelL)} L` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <TeamPlannerCard
        base={val("durationMin") && val("tankL") ? {
          durationMin: val("durationMin")!, tankL: val("tankL")!, pitLossS: val("pitLossS") ?? 0, driverChangeS: val("driverChangeS") ?? 0,
          marginLaps: val("marginLaps") ?? 0, maxStintMin: val("maxDriveMin") ?? 0, maxTotalMin: val("maxTotalMin") ?? 0,
        } : null}
        car={entry?.car ?? ""} track={entry?.track ?? state?.trackName ?? ""}
        me={(() => {
          const row = state?.standings?.find((r) => String(r.carNumber) === String(state?.playerCarNumber));
          return { name: row?.driverName ?? "", lapS: val("lapS"), fuelPerLap: val("fuelPerLap"), iRating: (row as { iRating?: number | null } | undefined)?.iRating ?? null };
        })()}
      />
    </div>
  );
};
