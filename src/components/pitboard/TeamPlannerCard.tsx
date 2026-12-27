import React, { useMemo, useState } from "react";
import { newProfile, parseTeam, parseProfiles, exportProfile, planTeam, teamPlanText, hasData, MAX_DRIVERS, MAX_SEQ, DEFAULT_SEQ, type DriverProfile, type TeamInput } from "../../utils/teamPlan";

const SEQ_KEY = "ifuel-planner-team-seq";
const TEAM_KEY = "ifuel-planner-team";
const readTeam = (): DriverProfile[] => { try { return parseTeam(localStorage.getItem(TEAM_KEY)); } catch { return []; } };
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const lapFmt = (s: number) => { const t = Math.round(s * 10) / 10; const m = Math.floor(t / 60); return `${m}:${(t - m * 60).toFixed(1).padStart(4, "0")}`; };
const hhmm = (s: number) => `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`;
/** "1:41.5" o "101,5" o "101.5" → segundos */
const parseLap = (v: string): number => {
  const t = v.trim().replace(",", ".");
  const m = /^(\d+):(\d{1,2}(?:\.\d+)?)$/.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2]) : Number(t);
};

export type TeamBase = Omit<TeamInput, "mode" | "seqStints">;
type Me = { name: string; lapS: number | null; fuelPerLap: number | null; iRating: number | null };

/** Plan de relevos del equipo: cada piloto con su ritmo y consumo (de iFuel, de un .ibt o a mano) y el reparto de stints. */
export const TeamPlannerCard: React.FC<{ base: TeamBase | null; car: string; track: string; me: Me }> = ({ base, car, track, me }) => {
  const [team, setTeamState] = useState<DriverProfile[]>(readTeam);
  const [mode, setMode] = useState<"equal" | "pace">("equal");
  const [seq, setSeqState] = useState<number>(() => { try { const v = Number(localStorage.getItem(SEQ_KEY)); return v >= 1 && v <= MAX_SEQ ? v : DEFAULT_SEQ; } catch { return DEFAULT_SEQ; } });
  const setSeq = (v: number) => { setSeqState(v); try { localStorage.setItem(SEQ_KEY, String(v)); } catch { /* en memoria */ } };
  const [paste, setPaste] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const persist = (next: DriverProfile[]) => { setTeamState(next); try { localStorage.setItem(TEAM_KEY, JSON.stringify(next)); } catch { /* en memoria */ } };
  const update = (id: string, patch: Partial<DriverProfile>) => persist(team.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const add = (p: DriverProfile) => persist([...team, p].slice(0, MAX_DRIVERS));

  const plan = useMemo(() => (base ? planTeam({ ...base, seqStints: seq, mode }, team) : null), [base, mode, seq, team]);
  const title = `${[car, track].filter(Boolean).join(" · ") || "Plan de relevos"} · ${mode === "pace" ? "por ritmo" : "equilibrado"}`;

  const importText = () => {
    const r = parseProfiles(paste);
    if (!r.profiles.length) { setMsg(r.rejected ? "Las fichas pegadas no son válidas" : "No he encontrado fichas en el texto"); return; }
    // si ya hay un piloto con ese nombre se actualiza en lugar de duplicarlo
    let next = [...team];
    for (const p of r.profiles) {
      const i = next.findIndex((x) => x.name.toLowerCase() === p.name.toLowerCase());
      if (i >= 0) next[i] = { ...next[i], lapS: p.lapS, fuelPerLap: p.fuelPerLap, iRating: p.iRating ?? next[i].iRating, source: "ifuel" };
      else next.push(p);
    }
    next = next.slice(0, MAX_DRIVERS);
    persist(next); setPaste("");
    setMsg(`${r.profiles.length} ficha${r.profiles.length > 1 ? "s" : ""} importada${r.profiles.length > 1 ? "s" : ""}${r.rejected ? ` (${r.rejected} descartada${r.rejected > 1 ? "s" : ""})` : ""}`);
  };

  const importIbt = async () => {
    const api = window.ifuelOverlay;
    if (!api?.ibtPickMany || !api.ibtProfile) { setMsg("Importar telemetría solo funciona en la app instalada"); return; }
    setBusy(true); setMsg(null);
    try {
      const files = await api.ibtPickMany();
      let ok = 0; const errs: string[] = [];
      const next = [...team];
      for (const f of files) {
        const r = await api.ibtProfile(f.path);
        if (!r.ok || !r.result) { errs.push(`${f.name}: ${r.error ?? "error"}`); continue; }
        const x = r.result;
        const name = x.name || f.name.replace(/\.ibt$/i, "");
        const patch = { lapS: x.lapS, fuelPerLap: x.fuelPerLap ?? 0, iRating: x.iRating, source: "ibt" as const };
        const i = next.findIndex((p) => p.name.toLowerCase() === name.toLowerCase());
        if (i >= 0) next[i] = { ...next[i], ...patch, fuelPerLap: x.fuelPerLap ?? next[i].fuelPerLap };
        else next.push(newProfile(name, patch, Date.now() + ok));
        ok++;
        if (x.fuelPerLap == null) errs.push(`${name}: el archivo no trae combustible, escribe su consumo a mano`);
      }
      persist(next.slice(0, MAX_DRIVERS));
      setMsg([ok ? `${ok} piloto${ok > 1 ? "s" : ""} desde telemetría` : "", ...errs].filter(Boolean).join(" · ") || "No se ha elegido ningún archivo");
    } catch (e) { setMsg(`No se pudo leer la telemetría: ${e instanceof Error ? e.message : String(e)}`); }
    finally { setBusy(false); }
  };

  const copy = (id: string, text: string) => { void navigator.clipboard?.writeText(text).then(() => { setCopied(id); setTimeout(() => setCopied(null), 1500); }).catch(() => {}); };
  const canExportMe = me.lapS != null && me.fuelPerLap != null;

  return (
    <section className="pb-team">
      <button type="button" className="pb-team__head" aria-expanded={open} onClick={() => setOpen(!open)}>
        Equipo y relevos {team.length > 0 && <small>· {team.filter(hasData).length}/{team.length} pilotos con datos</small>}
      </button>
      {open && (
        <div className="pb-team__body">
          <p className="pb-team__hint">Cada piloto con su ritmo y consumo. Se rellena con la ficha de iFuel, con su telemetría (.ibt) o a mano.</p>
          <div className="pb-team__actions">
            <button type="button" onClick={() => add(newProfile("Piloto " + (team.length + 1)))} disabled={team.length >= MAX_DRIVERS}>Añadir piloto</button>
            <button type="button" onClick={() => void importIbt()} disabled={busy}>{busy ? "Leyendo…" : "Importar telemetría (.ibt)"}</button>
            {canExportMe && (
              <button type="button" onClick={() => copy("me", exportProfile({ name: me.name, lapS: me.lapS!, fuelPerLap: me.fuelPerLap!, iRating: me.iRating }, car, track))}>
                {copied === "me" ? "Copiada" : "Copiar mi ficha"}
              </button>
            )}
          </div>
          <div className="pb-team__paste">
            <textarea rows={2} value={paste} placeholder="Pega aquí las fichas de iFuel de tus pilotos (una por línea)" aria-label="Fichas de iFuel" onChange={(e) => setPaste(e.target.value)} />
            <button type="button" onClick={importText} disabled={!paste.trim()}>Importar fichas</button>
          </div>
          {msg && <p className="pb-team__msg" role="status">{msg}</p>}

          {team.length > 0 && (
            <table className="pb-planner__tbl pb-team__tbl">
              <thead><tr><th>Piloto</th><th>Ritmo</th><th>L/vuelta</th><th>iRating</th><th>Máx. min</th><th>Seguidos</th><th>Datos</th><th></th></tr></thead>
              <tbody>
                {team.map((p) => (
                  <tr key={p.id} className={hasData(p) ? "" : "is-missing"}>
                    <td><input aria-label="Nombre" value={p.name} maxLength={40} onChange={(e) => update(p.id, { name: e.target.value })} /></td>
                    <td><input aria-label={`Ritmo de ${p.name}`} defaultValue={p.lapS > 0 ? lapFmt(p.lapS) : ""} key={`${p.id}-l-${p.lapS}`} placeholder="1:41.5" inputMode="decimal" onBlur={(e) => { const v = parseLap(e.target.value); if (Number.isFinite(v) && v >= 20 && v <= 1200) update(p.id, { lapS: v, source: p.source === "manual" ? "manual" : p.source }); }} /></td>
                    <td><input aria-label={`Consumo de ${p.name}`} defaultValue={p.fuelPerLap > 0 ? p.fuelPerLap.toFixed(2) : ""} key={`${p.id}-f-${p.fuelPerLap}`} placeholder="3.10" inputMode="decimal" onBlur={(e) => { const v = Number(e.target.value.replace(",", ".")); if (Number.isFinite(v) && v >= 0.05 && v <= 60) update(p.id, { fuelPerLap: v }); }} /></td>
                    <td><input aria-label={`iRating de ${p.name}`} defaultValue={p.iRating ?? ""} key={`${p.id}-r-${p.iRating}`} inputMode="numeric" onBlur={(e) => { const v = Math.round(Number(e.target.value)); update(p.id, { iRating: Number.isFinite(v) && v > 0 && v <= 30000 ? v : null }); }} /></td>
                    <td><input aria-label={`Máximo de ${p.name}`} defaultValue={p.maxDriveMin || ""} key={`${p.id}-m-${p.maxDriveMin}`} placeholder="sin tope" inputMode="numeric" onBlur={(e) => { const v = Math.round(Number(e.target.value)); update(p.id, { maxDriveMin: Number.isFinite(v) && v > 0 && v <= 2000 ? v : 0 }); }} /></td>
                    <td><select aria-label={`Stints seguidos de ${p.name}`} value={p.seq ?? 0} onChange={(e) => { const v = Number(e.target.value); update(p.id, { seq: v >= 1 ? v : undefined }); }}>
                      <option value={0}>equipo ({seq})</option>
                      {Array.from({ length: MAX_SEQ }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n === 1 ? "1 (sin doblar)" : n === 2 ? "2 (doble)" : n}</option>)}
                    </select></td>
                    <td><small>{p.source === "ifuel" ? "iFuel" : p.source === "ibt" ? "telemetría" : "a mano"}</small></td>
                    <td><button type="button" aria-label={`Quitar a ${p.name}`} onClick={() => persist(team.filter((x) => x.id !== p.id))}>✕</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {team.length > 0 && base && (
            <div className="pb-team__mode" role="group" aria-label="Cómo repartir">
              <button type="button" className={mode === "equal" ? "is-on" : ""} aria-pressed={mode === "equal"} onClick={() => setMode("equal")}>Equilibrado</button>
              <button type="button" className={mode === "pace" ? "is-on" : ""} aria-pressed={mode === "pace"} onClick={() => setMode("pace")}>Por ritmo</button>
              <label className="pb-team__seq">Stints seguidos por turno
                <select value={seq} onChange={(e) => setSeq(Number(e.target.value))}>
                  {Array.from({ length: MAX_SEQ }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n === 1 ? "1 (sin doblar)" : n === 2 ? "2 (doblar)" : n}</option>)}
                </select>
              </label>
            </div>
          )}

          {plan ? (
            <>
              <p className="pb-team__sum"><b>{plan.totalLaps}</b> vueltas · <b>{plan.stops}</b> paradas · {Math.round(plan.pitTimeS)} s en boxes · {Math.round(plan.totalFuelL)} L</p>
              <table className="pb-planner__tbl">
                <thead><tr><th>#</th><th>Piloto</th><th>Vueltas</th><th>Desde</th><th>Horas</th><th>Repostar</th></tr></thead>
                <tbody>
                  {plan.stints.map((s) => (
                    <tr key={s.n}><td>{s.n}</td><td>{s.name}</td><td>{s.laps}</td><td>V{s.fromLap}</td><td>{hhmm(s.startS)}–{hhmm(s.endS)}</td><td>{s.refuelL != null ? `${Math.round(s.refuelL)} L` : "meta"}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="pb-team__per">{plan.drivers.map((d) => `${d.name} ${mmss(d.driveS)} (${Math.round(d.pct)} %)`).join(" · ")}</p>
              {plan.warnings.map((w) => <p key={w} className="pb-team__warn">⚠ {w}</p>)}
              <button type="button" onClick={() => copy("plan", teamPlanText(title, plan))}>{copied === "plan" ? "Copiado" : "Copiar plan como texto"}</button>
            </>
          ) : team.length > 0 ? <p className="pb-team__hint">Falta ritmo y consumo de algún piloto, o datos de carrera (duración y depósito).</p> : null}
        </div>
      )}
    </section>
  );
};
