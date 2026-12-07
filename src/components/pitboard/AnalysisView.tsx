import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { IbtAnalysis, IbtOther, IbtProfileLap } from "../../types/ibt";
import { lapStr } from "./fmt";
import { lapAdvice } from "../../utils/lapAdvice";

type FileItem = { path: string; name: string; size: number; mtimeMs: number };

const fmtMB = (b: number) => `${(b / 1048576).toFixed(0)} MB`;
const fmtDate = (ms: number) => new Date(ms).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const sgn = (v: number | null | undefined, d = 2) => (v == null ? "–" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}`);

/** Serie como polilínea SVG. */
function path(vals: number[], w: number, h: number, min: number, max: number): string {
  const n = vals.length;
  if (n < 2 || max <= min) return "";
  let d = "";
  for (let i = 0; i < n; i += 2) {
    const x = (i / (n - 1)) * w;
    const y = h - ((vals[i] - min) / (max - min)) * h;
    d += `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
  }
  return d;
}

const Chart: React.FC<{
  title: string; h?: number; min: number; max: number; unit?: string; zero?: boolean;
  series: { vals: number[]; cls: string }[]; marks: { x: number; label: string }[]; lengthM: number;
  /** tramos de pista resaltados (zona de curva donde pierdes o ganas) */
  bands?: { from: number; to: number; cls: string }[];
}> = ({ title, h = 110, min, max, unit, zero, series, marks, lengthM, bands }) => {
  const W = 1000;
  const zy = h - ((0 - min) / (max - min)) * h;
  return (
    <div className="pb-an__chart">
      <span className="pb-lbl">{title}{unit ? ` (${unit})` : ""}</span>
      <svg viewBox={`0 0 ${W} ${h}`} preserveAspectRatio="none" role="img" aria-label={title}>
        {(bands ?? []).map((b, i) => <rect key={i} x={(b.from / lengthM) * W} width={Math.max(2, ((b.to - b.from) / lengthM) * W)} y={0} height={h} className={`pb-an__band ${b.cls}`} />)}
        {marks.map((m) => <line key={m.label} x1={(m.x / lengthM) * W} x2={(m.x / lengthM) * W} y1={0} y2={h} className="pb-an__mark" />)}
        {zero && <line x1={0} x2={W} y1={zy} y2={zy} className="pb-an__zero" />}
        {series.map((s, i) => <path key={i} d={path(s.vals, W, h, min, max)} className={`pb-an__line ${s.cls}`} fill="none" />)}
      </svg>
    </div>
  );
};

/** Evolución de tiempos de vuelta de la sesión (vueltas limpias); pulsa un punto para compararla. */
const LapTrend: React.FC<{ laps: IbtAnalysis["laps"]; best: number; sel: number | null; onPick: (n: number) => void }> = ({ laps, best, sel, onPick }) => {
  const pts = laps.filter((l) => l.clean && l.timeS != null) as (IbtAnalysis["laps"][number] & { timeS: number })[];
  const max = best * 1.04;
  const W = 1000, H = 90;
  const x = (i: number) => (pts.length < 2 ? W / 2 : (i / (pts.length - 1)) * (W - 20) + 10);
  const y = (t: number) => H - 8 - ((Math.min(t, max) - best) / (max - best)) * (H - 16);
  return (
    <div className="pb-an__chart">
      <span className="pb-lbl">Evolución de la sesión (vueltas limpias · eje: de tu mejor a +4 %)</span>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Evolución de tiempos de vuelta">
        <path d={pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.timeS).toFixed(1)}`).join("")} className="pb-an__line cur" fill="none" />
        {pts.map((p, i) => (
          <circle key={p.n} cx={x(i)} cy={y(p.timeS)} r={p.n === sel ? 7 : 4} className={p.timeS === best ? "pb-an__dot best" : "pb-an__dot"} onClick={() => onPick(p.n)}><title>{`V${p.n} · ${lapStr(p.timeS)}`}</title></circle>
        ))}
      </svg>
    </div>
  );
};

/** Mapa del circuito (vuelta de referencia coloreada por velocidad) con el número de cada curva. */
const TrackMap: React.FC<{ map: NonNullable<IbtAnalysis["map"]>; hot: number | null; onHot: (id: number | null) => void }> = ({ map, hot, onHot }) => {
  const S = 300, pad = 16;
  const w = map.aspect * (S - 2 * pad), h = map.h * (S - 2 * pad);
  const ox = (S - w) / 2, oy = (S - h) / 2;
  const X = (x: number) => ox + x * (S - 2 * pad), Y = (y: number) => oy + y * (S - 2 * pad);
  const vs = map.pts.map((p) => p[2]);
  const vmin = Math.min(...vs), vmax = Math.max(...vs);
  const col = (v: number) => `hsl(${Math.round(((v - vmin) / Math.max(1, vmax - vmin)) * 120)} 85% 55%)`; // rojo lento → verde rápido
  return (
    <div className="pb-an__map">
      <span className="pb-lbl">Circuito · color = velocidad</span>
      <svg viewBox={`0 0 ${S} ${S}`} role="img" aria-label="Mapa del circuito">
        {map.pts.map((p, i) => {
          const q = map.pts[(i + 1) % map.pts.length];
          return <line key={i} x1={X(p[0])} y1={Y(p[1])} x2={X(q[0])} y2={Y(q[1])} stroke={col(p[2])} strokeWidth={4} strokeLinecap="round" />;
        })}
        <circle cx={X(map.start[0])} cy={Y(map.start[1])} r={5} className="pb-an__sf"><title>Salida / meta</title></circle>
        {map.corners.map((c) => (
          <g key={c.id} className={hot === c.id ? "pb-an__cn is-hot" : "pb-an__cn"} onMouseEnter={() => onHot(c.id)} onMouseLeave={() => onHot(null)}>
            <circle cx={X(c.x)} cy={Y(c.y)} r={hot === c.id ? 11 : 9} />
            <text x={X(c.x)} y={Y(c.y) + 3.5} textAnchor="middle">{c.id}</text>
          </g>
        ))}
      </svg>
    </div>
  );
};

/** Pestaña Análisis: informe de vueltas desde los .ibt que iRacing guarda en Documentos\iRacing\telemetry. */
export const AnalysisView: React.FC = () => {
  const api = typeof window !== "undefined" ? window.ifuelOverlay : undefined;
  const available = !!api?.ibtList && !!api?.ibtAnalyze;
  const [dir, setDir] = useState<string>("");
  const [exists, setExists] = useState(true);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [sel, setSel] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [rep, setRep] = useState<IbtAnalysis | null>(null);
  const [lapSel, setLapSel] = useState<number | null>(null);
  const [fastOnly, setFastOnly] = useState<boolean>(() => { try { return localStorage.getItem("ifuel-an-fast") === "1"; } catch { return false; } });
  const [other, setOther] = useState<{ path: string; name: string } | null>(null);
  const [hot, setHot] = useState<number | null>(null);
  const toggleFast = () => setFastOnly((v) => { try { localStorage.setItem("ifuel-an-fast", v ? "0" : "1"); } catch { /* en memoria */ } return !v; });

  const refresh = useCallback(async () => {
    if (!api?.ibtList) return;
    const r = await api.ibtList();
    setDir(r.dir); setExists(r.exists); setFiles(r.files);
    setSel((cur) => cur || r.files[0]?.path || "");
  }, [api]);
  useEffect(() => { void refresh(); }, [refresh]);

  const run = useCallback(async (p: string, otherPath: string | null = null) => {
    if (!api?.ibtAnalyze || !p) return;
    setBusy(true); setErr(null);
    try {
      const r = await api.ibtAnalyze(p, otherPath);
      if (!r.ok) { setErr(r.error ?? "No se pudo analizar el archivo"); setRep(null); return; }
      const a = r.result as IbtAnalysis;
      setRep(a);
      setLapSel(a.profile?.laps.find((l) => l.lap !== a.reference?.lap)?.lap ?? null);
    } finally { setBusy(false); }
  }, [api]);

  const pickOther = async () => {
    const f = await api?.ibtPick?.();
    if (f) { setFiles((cur) => [{ path: f.path, name: f.name, size: 0, mtimeMs: Date.now() }, ...cur.filter((x) => x.path !== f.path)]); setSel(f.path); void run(f.path); }
  };

  const pickCompare = async () => {
    const f = await api?.ibtPick?.();
    if (f && sel) { setOther({ path: f.path, name: f.name }); void run(sel, f.path); }
  };
  const clearCompare = () => { setOther(null); if (sel) void run(sel, null); };
  const oth: IbtOther | null = rep?.other && !rep.other.error ? rep.other : null;

  const ref = rep?.profile?.laps.find((l) => l.lap === rep.reference?.lap) ?? null;
  const cur: IbtProfileLap | null = rep?.profile?.laps.find((l) => l.lap === lapSel) ?? null;
  const adv = useMemo(() => (rep?.corners && lapSel != null && !fastOnly ? lapAdvice(rep.corners, lapSel) : null), [rep, lapSel, fastOnly]);
  const marks = useMemo(() => (rep?.corners ?? []).map((c) => ({ x: c.apexM, label: `T${c.id}` })), [rep]);

  if (!available) return <div className="pb-an"><div className="pb-an__note">El análisis de .ibt solo está disponible en la app de escritorio.</div></div>;

  return (
    <div className="pb-an">
      <div className="pb-an__bar">
        <select value={sel} onChange={(e) => setSel(e.target.value)} aria-label="Archivo de telemetría">
          {files.length === 0 && <option value="">Sin archivos .ibt</option>}
          {files.map((f) => <option key={f.path} value={f.path}>{f.name}{f.size ? ` · ${fmtMB(f.size)}` : ""} · {fmtDate(f.mtimeMs)}</option>)}
        </select>
        <button type="button" disabled={!sel || busy} onClick={() => void run(sel, other?.path ?? null)}>{busy ? "Analizando…" : "Analizar"}</button>
        <button type="button" onClick={() => void pickOther()}>Abrir otro .ibt…</button>
        <button type="button" className={fastOnly ? "on" : ""} aria-pressed={fastOnly} onClick={toggleFast} title="Muestra solo tu mejor vuelta: mapa, curvas y trazas, sin comparar con el resto de la sesión">Solo vuelta rápida</button>
        <button type="button" disabled={!sel || busy} onClick={() => void pickCompare()} title="Carga el .ibt de otro piloto (mismo circuito) y compara su mejor vuelta con la tuya">Comparar con otro piloto…</button>
        {other && <button type="button" onClick={clearCompare} title={other.name}>✕ Quitar comparación</button>}
        <button type="button" onClick={() => void refresh()} title="Releer la carpeta">↻</button>
      </div>

      {(!exists || files.length === 0) && (
        <div className="pb-an__note pb-an__note--warn">
          No hay telemetría .ibt en <code>{dir || "Documentos\\iRacing\\telemetry"}</code>. iRacing solo la guarda si activas la grabación en pista:
          pulsa <b>Alt+L</b> (por defecto) para empezar y parar el registro, o pon <code>telemetryDiskFile=1</code> en <code>app.ini</code> para grabar siempre.
          Cada archivo ocupa unos 4 MB por minuto. iFuel no graba nada: solo lee esos archivos.
        </div>
      )}
      {err && <div className="pb-an__note pb-an__note--warn">{err}</div>}

      {rep && (
        <>
          <div className="pb-an__head">
            <b>{rep.meta.track}</b><span>{rep.meta.car}</span><span>{rep.meta.sessionType ?? ""}</span>
            {rep.summary && (
              <span className="pb-an__sum">
                Mejor <b className="pb-num">{lapStr(rep.summary.bestS)}</b> · media <b className="pb-num">{lapStr(rep.summary.meanS)}</b>
                {rep.summary.stdS != null && <> · σ <b className="pb-num">{rep.summary.stdS.toFixed(2)} s</b></>}
                {rep.summary.idealS != null && <> · ideal <b className="pb-num">{lapStr(rep.summary.idealS)}</b> <small>({sgn(rep.summary.idealS - rep.summary.bestS)} s)</small></>}
                {rep.summary.fuelPerLapL != null && <> · <b className="pb-num">{rep.summary.fuelPerLapL.toFixed(2)} L/v</b></>} · {rep.summary.comparableLaps} vueltas comparables
              </span>
            )}
          </div>
          {rep.other?.error && <div className="pb-an__note pb-an__note--warn">Comparación: {rep.other.error}</div>}
          {oth && (
            <div className="pb-an__note">
              Comparando tu mejor vuelta (V{rep.reference?.lap}, {lapStr(rep.reference?.timeS ?? 0)}) con la mejor de {oth.userName ?? "otro piloto"}{oth.car ? ` (${oth.car})` : ""}: V{oth.lap} · <b className="pb-num">{lapStr(oth.timeS ?? 0)}</b>{" "}
              <small>({sgn((oth.timeS ?? 0) - (rep.reference?.timeS ?? 0))} s frente a ti)</small>
            </div>
          )}
          {rep.error && <div className="pb-an__note pb-an__note--warn">{rep.error}. Necesitas al menos una vuelta completa sin pasar por boxes.</div>}
          {rep.summary && rep.summary.comparableLaps < 3 && !rep.error && (
            <div className="pb-an__note">Pocas vueltas limpias ({rep.summary.comparableLaps}): las comparaciones y la consistencia mejoran con 5 o más.</div>
          )}

          {!fastOnly && rep.laps.filter((l) => l.clean && l.timeS != null).length > 4 && <LapTrend laps={rep.laps} best={rep.reference?.timeS ?? 0} sel={lapSel} onPick={(n) => rep.profile?.laps.some((p) => p.lap === n) && n !== rep.reference?.lap && setLapSel(n)} />}

          <div className="pb-an__grid">
            <div className="pb-an__col">
              {rep.map && <TrackMap map={rep.map} hot={hot} onHot={setHot} />}
              {!rep.map && <div className="pb-an__note">Este .ibt no trae posición GPS (Lat/Lon): no se puede dibujar el mapa.</div>}
              {!fastOnly && <>
              <span className="pb-lbl">Vueltas</span>
              <table className="pb-an__tbl">
                <thead><tr><th>V</th><th>Tiempo</th><th>vs mejor</th><th></th></tr></thead>
                <tbody>
                  {rep.laps.map((l) => {
                    const isRef = rep.reference?.lap === l.n;
                    const d = l.timeS != null && rep.reference ? l.timeS - rep.reference.timeS : null;
                    const inProfile = rep.profile?.laps.some((p) => p.lap === l.n);
                    return (
                      <tr key={l.n} className={`${lapSel === l.n ? "is-now" : ""}${inProfile ? " pb-an__pick" : ""}`} onClick={() => inProfile && !isRef && setLapSel(l.n)}>
                        <td>{l.n}</td>
                        <td className="pb-num">{l.timeS != null ? lapStr(l.timeS) : "–"}</td>
                        <td>{isRef ? "mejor" : sgn(d)}</td>
                        <td className="pb-an__tag">{l.reason ?? (l.offTrackS > 0.2 ? `fuera ${l.offTrackS.toFixed(1)} s` : "")}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {rep.topLosses && rep.topLosses.length > 0 && (
                <>
                  <span className="pb-lbl pb-an__h">Dónde pierdes más (media vs tu mejor)</span>
                  <div className="pb-an__loss">
                    {rep.topLosses.map((t) => (
                      <div key={t.id}>
                        <b>T{t.id}</b> <small>{t.apexM} m</small> <em>{sgn(t.lossAvgS, 3)} s</em>
                        {t.incidents.map((i) => <p key={i.lap} className="pb-an__inc">V{i.lap}: {i.lossS.toFixed(1)} s perdidos (error o incidente)</p>)}
                        {t.tips.map((tp, k) => <p key={k}>{tp}</p>)}
                      </div>
                    ))}
                  </div>
                </>
              )}

              {rep.corners && rep.summary?.idealS != null && (() => {
                const gains = rep.corners.filter((c) => (c.potentialS ?? 0) >= 0.03 && c.optimalTips && c.optimalTips.length)
                  .sort((a, b) => (b.potentialS ?? 0) - (a.potentialS ?? 0)).slice(0, 6);
                if (!gains.length) return null;
                return (
                  <>
                    <span className="pb-lbl pb-an__h">Vuelta óptima: dónde ganar tiempo ({lapStr(rep.summary.idealS)}, {sgn(rep.summary.idealS - rep.summary.bestS)} s)</span>
                    <div className="pb-an__loss">
                      {gains.map((c) => (
                        <div key={c.id}>
                          <b>T{c.id}</b> <small>{c.apexM} m</small> <em>−{(c.potentialS ?? 0).toFixed(3)} s</em>
                          {(c.optimalTips ?? []).map((tp, k) => <p key={k}>{tp}</p>)}
                        </div>
                      ))}
                    </div>
                  </>
                );
              })()}
              </>}
            </div>

            <div className="pb-an__col pb-an__col--wide">
              {ref && rep.profile && (fastOnly || cur) && (
                <>
                  <div className="pb-an__legend">
                    <span className="l-ref">Mejor (V{ref.lap})</span>
                    {!fastOnly && cur && <span className="l-cur">V{cur.lap}</span>}
                    {oth && <span className="l-oth">{oth.userName ?? "Otro piloto"} (V{oth.lap})</span>}
                    {!fastOnly && <small>Pulsa una vuelta de la tabla para compararla</small>}
                  </div>
                  {(() => {
                    const show = fastOnly ? null : cur;
                    const ser = (k: "speed" | "brake" | "throttle") => [
                      { vals: ref[k], cls: "ref" },
                      ...(show ? [{ vals: show[k], cls: "cur" }] : []),
                      ...(oth?.[k] ? [{ vals: oth[k] as number[], cls: "oth" }] : []),
                    ];
                    const deltas = [...(show ? [{ vals: show.delta, cls: "cur" }] : []), ...(oth?.delta ? [{ vals: oth.delta, cls: "oth" }] : [])];
                    const all = deltas.flatMap((d) => d.vals);
                    const zone = (id: number) => rep.corners?.find((c) => c.id === id);
                    const bands = show && adv ? [...adv.losses.map((a) => ({ id: a.id, cls: "loss" })), ...adv.gains.map((a) => ({ id: a.id, cls: "gain" }))].flatMap((b) => { const c = zone(b.id); return c ? [{ from: c.zoneStartM, to: c.zoneEndM, cls: b.cls }] : []; }) : [];
                    const vmax = Math.ceil(Math.max(...ref.speed, ...(show?.speed ?? []), ...(oth?.speed ?? [])) / 20) * 20;
                    return (
                      <>
                        <Chart title="Velocidad" unit="km/h" min={0} max={vmax} series={ser("speed")} marks={marks} lengthM={rep.meta.trackLengthM} />
                        <Chart title="Freno" min={0} max={1} h={70} series={ser("brake")} marks={marks} lengthM={rep.meta.trackLengthM} />
                        <Chart title="Acelerador" min={0} max={1} h={70} series={ser("throttle")} marks={marks} lengthM={rep.meta.trackLengthM} />
                        {deltas.length > 0 && <Chart title={`Tiempo perdido acumulado${show ? ` V${show.lap}` : ""}${show && oth ? " y" : ""}${oth ? " otro piloto" : ""} vs tu mejor`} unit="s" zero min={Math.min(-0.2, ...all)} max={Math.max(0.2, ...all)} series={deltas} marks={marks} lengthM={rep.meta.trackLengthM} bands={bands} />}
                      </>
                    );
                  })()}
                  <div className="pb-an__marks">{marks.map((m) => <span key={m.label} style={{ left: `${(m.x / rep.meta.trackLengthM) * 100}%` }}>{m.label}</span>)}</div>
                </>
              )}
              {!fastOnly && cur && adv && ref && (() => {
                const t = rep.laps.find((l) => l.n === cur.lap)?.timeS;
                const dLap = t != null && rep.reference ? t - rep.reference.timeS : cur.delta[cur.delta.length - 1] ?? null;
                const rest = dLap != null ? dLap - adv.cornerLossS : null;
                const tone = (v: number | null) => (v == null ? "" : v > 0.02 ? "pb-bad" : v < -0.02 ? "pb-good" : "");
                return (
                  <div className="pb-an__cmp">
                    <span className="pb-lbl pb-an__h">V{cur.lap} frente a tu mejor (V{ref.lap}) · dónde se va el tiempo</span>
                    <div className="pb-an__kpis">
                      <div><span className="pb-lbl">Δ vuelta</span><b className={`pb-num ${tone(dLap)}`}>{sgn(dLap, 3)} s</b></div>
                      <div><span className="pb-lbl">En curvas</span><b className={`pb-num ${tone(adv.cornerLossS)}`}>{sgn(adv.cornerLossS, 3)} s</b></div>
                      <div><span className="pb-lbl">Rectas y resto</span><b className={`pb-num ${tone(rest)}`}>{sgn(rest, 3)} s</b></div>
                    </div>
                    {adv.losses.length === 0 && <p className="pb-an__okline">No hay ninguna curva con pérdida clara (≥ 0,03 s) en esta vuelta{rest != null && rest > 0.05 ? ": el tiempo se va en rectas y transiciones (tráfico, rebufo o línea general)" : ""}.</p>}
                    <div className="pb-an__loss">
                      {adv.losses.slice(0, 6).map((a) => (
                        <div key={a.id} className={hot === a.id ? "is-hot" : ""} onMouseEnter={() => setHot(a.id)} onMouseLeave={() => setHot(null)}>
                          <b>T{a.id}</b> <small>{a.apexM} m</small> <em>{sgn(a.lossS, 3)} s</em>
                          {a.lossS > 2 && <p className="pb-an__inc">Error o incidente (más de 2 s perdidos)</p>}
                          {a.tips.map((tp, k) => <p key={k}>{tp}</p>)}
                        </div>
                      ))}
                    </div>
                    {adv.gains.length > 0 && <p className="pb-an__okline pb-good">Mejor que tu referencia en {adv.gains.slice(0, 4).map((g) => `T${g.id} (${sgn(g.lossS, 3)} s)`).join(" · ")}: repite esa forma de hacerlo.</p>}
                  </div>
                );
              })()}

              {rep.corners && rep.corners.length > 0 && (
                <>
                  <span className="pb-lbl pb-an__h">Curvas (referencia = tu mejor vuelta)</span>
                  <table className="pb-an__tbl">
                    <thead><tr><th>Curva</th><th>m</th><th>Mín km/h</th><th>Frena en</th><th>Freno máx</th><th>Gas tras vértice</th>{!fastOnly && cur && <th>V{cur.lap} Δ</th>}{!fastOnly && <><th>Pérdida media</th><th>Potencial</th><th>σ mín km/h</th></>}{oth && <><th>Otro: mín</th><th>Otro: frena en</th><th>Otro vs tú</th></>}</tr></thead>
                    <tbody>
                      {rep.corners.map((c) => (
                        <tr key={c.id} className={hot === c.id ? "is-now" : ""} onMouseEnter={() => setHot(c.id)} onMouseLeave={() => setHot(null)}>
                          <td>T{c.id}</td><td>{c.apexM}</td><td>{c.ref.minKph.toFixed(0)}</td>
                          <td>{c.ref.brakeStartM != null ? `${Math.round(c.ref.brakeStartM)} m` : "sin freno"}</td>
                          <td>{c.ref.peakBrake != null ? `${Math.round(c.ref.peakBrake * 100)} %` : "–"}</td>
                          <td>{c.ref.throttleAfterApexM != null ? `+${Math.round(c.ref.throttleAfterApexM)} m` : "–"}</td>
                          {!fastOnly && cur && (() => { const v = c.rows.find((r) => r.lap === cur.lap)?.loss; return <td className={v == null ? "" : v > 0.03 ? "pb-bad" : v < -0.03 ? "pb-good" : ""}>{sgn(v, 3)}</td>; })()}{!fastOnly && <><td>{sgn(c.lossAvgS, 3)}</td><td>{c.potentialS != null ? `−${c.potentialS.toFixed(3)} (V${c.bestZoneLap})` : "–"}</td><td>{c.stats.minKphStd != null ? c.stats.minKphStd.toFixed(1) : "–"}</td></>}
                          {oth && (() => { const o = oth.rows?.find((x) => x.id === c.id); return o ? <><td>{o.minKph.toFixed(0)}</td><td>{o.brakeStartM != null ? `${Math.round(o.brakeStartM)} m` : "sin freno"}</td><td className={o.lossS > 0.005 ? "pb-bad" : o.lossS < -0.005 ? "pb-good" : ""}>{sgn(o.lossS, 3)}</td></> : <><td>–</td><td>–</td><td>–</td></>; })()}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </div>
          </div>
        </>
      )}
      {!rep && !busy && files.length > 0 && !err && <div className="pb-an__note">Elige un archivo y pulsa Analizar. Se compara cada vuelta limpia con tu mejor vuelta de esa sesión. Con «Comparar con otro piloto…» puedes cargar su .ibt del mismo circuito.</div>}
    </div>
  );
};
