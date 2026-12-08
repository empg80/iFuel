import React from "react";
import type { IfuelState } from "../../useIfuelWebSocket";
import { pitCall } from "../../utils/pitCall";
import { useSafetyLaps, setSafetyLaps } from "../../utils/safetyMargin";
import { FuelSavingLine } from "../FuelSavingLine";
import { planDelta } from "../../utils/planDelta";
import { useFixedPlan, nextFixedStop, checkFixedPlan } from "../../utils/fixedPlan";

const f2s = (v: number, d = 2) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v).toFixed(d).replace(".", ",")}`;
const f1 = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? "–" : v.toFixed(d));

/** Plan de parada: qué hacer ahora, combustible, línea de carrera, cuándo parar y paradas previstas. */
export const PitPlanCard: React.FC<{ state: IfuelState | null }> = ({ state }) => {
  const margin = useSafetyLaps();
  const fixed = useFixedPlan();
  const plan = state?.fuelPlan ?? null;
  const call = pitCall(state?.pitClearAir ?? undefined, state?.lapNumber ?? null);
  const lap = state?.lapNumber ?? 0;
  const perLap = plan?.perLap ?? null;
  const remaining = plan?.remainingLaps ?? null;
  const total = fixed ? fixed.totalLaps : remaining != null && lap > 0 ? lap + remaining : null;
  const cap = state?.fuelCapacity ?? state?.fuelMax ?? state?.fuel ?? 0;
  const ratio = cap > 0 && state ? Math.min(1, Math.max(0, state.fuel / cap)) : 0;
  const winS = plan?.windowStartLap ?? null;
  const winE = plan?.windowEndLap ?? null;
  // Escala de toda la carrera (V1 → meta): la barra muestra lo recorrido y lo que queda
  const pct = (l: number) => (total ? Math.min(100, Math.max(0, (l / total) * 100)) : 0);
  const meta = total ? Math.max(lap, Math.ceil(total) - 1) : null;
  const stops = fixed ? fixed.stops.map((x) => x.lap) : plan?.stintLaps ?? [];
  const lastStop = stops.length ? stops[stops.length - 1] : null;
  const loss = state?.pitClearAir?.pitLossSeconds ?? null;
  // Litros de ESTA parada (no el total hasta meta, que puede superar el depósito) y consumo por vuelta
  const refuel = state?.estRefuel ?? plan?.litersNextStop ?? 0;
  const burn = perLap ?? state?.fuelAvg ?? state?.fuelLast ?? null;
  const rf = state?.raceFinish ?? null;
  const rfClass = rf && !rf.sameClass ? state?.classNames?.[rf.leaderClassId] ?? "otra clase" : null;
  const rivals = state?.rivalPits?.inWindow ?? [];
  const delta = planDelta(lap, state?.fuel ?? null, perLap, state?.fuelLast ?? null);
  const nextFx = fixed ? nextFixedStop(fixed, lap) : null;
  const fxCheck = fixed ? checkFixedPlan(fixed, lap, state?.fuel ?? null, perLap ?? state?.fuelAvg ?? state?.fuelLast ?? null, margin) : null;
  const toFinish = remaining != null && perLap ? remaining * perLap : null;

  return (
    <div className="pb-panel pb-plan" data-tone={call.tone}>
      <div className="pb-plan__hero">
        <div className="pb-plan__top">
          <div className="pb-plan__badge">{call.tone === "go" ? "GO" : call.tone === "bad" ? "!" : call.tone === "info" ? "OK" : "…"}</div>
          <div>
            <div className="pb-plan__headline">{call.headline}</div>
            <div className="pb-plan__sub">{call.sub}{loss != null ? ` · pérdida ${Math.round(loss)} s${state?.pitClearAir?.pitLossMeasured ? " (medida)" : " (est.)"}` : ""}</div>
          </div>
        </div>
        <div className="pb-plan__refuel">
          <span className="pb-lbl">Repostar</span>
          <b className="pb-num">{refuel > 0.05 ? f1(refuel) : "0"}<small> L</small></b>
        </div>
      </div>

      {call.laps.length > 0 && (
        <>
          <span className="pb-lbl pb-plan__h">Pit clear · cuándo parar</span>
          <div className="pb-plan__opts pb-plan__opts--big">
            {call.laps.slice(0, 5).map((o) => (
              <div key={o.lap} className={`pb-opt pb-opt--${o.score === 0 ? "go" : o.score === 1 ? "wait" : "bad"}${o.lap === call.pick ? " is-pick" : ""}`}>
                <b>V{o.lap}</b>
                <small>{o.score === 0 ? "aire limpio" : o.score === 1 ? "algo" : "tráfico"}</small>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="pb-plan__kpis">
        <div className="pb-kpi"><span className="pb-lbl">Depósito</span><b className="pb-num">{f1(state?.fuel)}<small> L</small></b></div>
        <div className="pb-kpi"><span className="pb-lbl">Autonomía</span><b className="pb-num">{state?.estLaps != null ? f1(state.estLaps) : "–"}<small> v</small></b></div>
        <div className="pb-kpi"><span className="pb-lbl">Consumo</span><b className="pb-num">{f1(burn, 2)}<small> L/v</small></b></div>
      </div>
      <div className="pb-plan__tank"><i style={{ width: `${ratio * 100}%` }} /></div>

      <div className="pb-plan__head">
        <span className="pb-lbl">Plan de carrera{plan?.stops != null ? ` · ${plan.stops} ${plan.stops === 1 ? "parada" : "paradas"}` : ""}</span>
        <span className="pb-plan__prog">V{lap || "–"}{meta ? <small> / V{meta}</small> : null}</span>
      </div>
      <div className="pb-plan__line">
        {total && <div className="pb-plan__done" style={{ width: `${pct(lap)}%` }} />}
        {total && winS != null && winE != null && <div className="pb-plan__win" style={{ left: `${pct(winS)}%`, width: `${Math.max(2, pct(winE) - pct(winS))}%` }} />}
        {total && stops.map((s) => <i key={s} className="pb-plan__stop" style={{ left: `${pct(s)}%` }} />)}
        {total && <i className="pb-plan__now" style={{ left: `${pct(lap)}%` }} />}
        {total && <i className="pb-plan__flag" />}
      </div>
      {total && delta && (
        <div className="pb-plan__reach" title="Hasta qué vuelta llega el depósito actual">
          <i className="pb-plan__reach-plan" style={{ left: `${pct(delta.reachPlan)}%` }} />
          <i className={`pb-plan__reach-real is-${delta.tone}`} style={{ left: `${pct(delta.reachReal)}%` }} />
        </div>
      )}
      <div className="pb-plan__ticks">
        <span className="is-win">{winS != null && winE != null ? `Ventana V${winS}–V${winE}` : ""}</span>
        <span className="is-end">{meta ? `Meta V${meta}` : ""}</span>
      </div>
      {delta ? (
        <div className={`pb-plan__delta is-${delta.tone}`}>
          <div className="pb-plan__delta-top"><span className="pb-lbl">Δ vs plan</span><b className="pb-num">{f2s(delta.burnDelta)} L/v</b></div>
          <div className="pb-plan__delta-sub">
            <span>{Math.abs(delta.lapsDelta) < 0.05 ? "autonomía como en el plan" : `${f2s(delta.lapsDelta, 1)} v de autonomía`}</span>
            <small className="pb-plan__legend">□ plan · ■ real</small>
          </div>
        </div>
      ) : (
        <div className="pb-plan__delta"><div className="pb-plan__delta-top"><span className="pb-lbl">Δ vs plan</span></div><div className="pb-plan__delta-sub"><span>necesita una vuelta completa</span></div></div>
      )}

      <FuelSavingLine saving={plan?.saving} />

      {rf && (
        <div className="pb-plan__finish">
          <span className="pb-lbl">Final</span>
          <span>{rf.leaderFinished ? "El líder ya vio la bandera: terminas en tu próximo paso por meta" : `Bandera del líder general #${rf.leaderCarNumber}${rfClass ? ` (${rfClass})` : ""}${rf.extraLap ? " · te toca 1 vuelta extra" : ""}`}</span>
        </div>
      )}

      {rivals.length > 0 && (
        <div className="pb-plan__rivals">
          <span className="pb-lbl">Rivales parando en tu ventana</span>
          <div>{rivals.slice(0, 5).map((r) => (
            <span key={r.carNumber} className={`pb-rival${r.sameClass ? "" : " pb-rival--other"}`}>#{r.carNumber} <small>{r.lapsToStop <= 0 ? "ya" : `en ${r.lapsToStop} v`}{r.known ? "" : " (est.)"}</small></span>
          ))}</div>
        </div>
      )}

      {fixed ? (
        <>
          <span className="pb-lbl pb-plan__h">Tu plan{fixed.label ? ` · ${fixed.label}` : ""}</span>
          {state?.trackName && fixed.label && state.trackName !== fixed.label && (
            <div className="pb-plan__fxwarn is-warn">El plan fijado es de {fixed.label}, estás en {state.trackName}</div>
          )}
          {fxCheck && <div className={`pb-plan__fxwarn is-${fxCheck.tone}`}>{fxCheck.text}</div>}
          <div className="pb-plan__rows">
            {fixed.stops.map((st, i) => {
              const done = st.lap < lap;
              const isNext = nextFx?.index === i;
              return (
                <div key={i} className={`${done ? "is-done" : ""}${isNext ? " is-next" : ""}`}>
                  <b>Parada {i + 1}</b>
                  <span>V{st.lap}{st.refuelL != null ? ` · +${Math.round(st.refuelL)} L` : ""}{isNext && lap > 0 ? ` · en ${Math.max(0, st.lap - lap + 1)} v` : ""}{done ? " · hecha" : ""}</span>
                </div>
              );
            })}
            <div><b>Hasta meta</b><span>V{fixed.totalLaps}{nextFx ? ` · quedan ${nextFx.left} ${nextFx.left === 1 ? "parada" : "paradas"}` : " · sin más paradas"}</span></div>
          </div>
        </>
      ) : (
        <>
          <span className="pb-lbl pb-plan__h">Paradas previstas</span>
          <div className="pb-plan__rows">
            {stops.length === 0 && <div><b>Sin paradas</b><span>{plan?.status === "no-stop" ? "llegas a meta" : "pendiente de datos"}</span></div>}
            {stops.slice(0, 2).map((s, i) => (
              <div key={s}><b>Parada {i + 1}</b><span>V{s}{i === 0 && plan?.litersNextStop ? ` · +${f1(plan.litersNextStop)} L` : ""}</span></div>
            ))}
            {stops.length > 2 && <div><b>…</b><span>+{stops.length - 2} más</span></div>}
            {toFinish != null && <div><b>Hasta meta</b><span>{f1(remaining)} v{lastStop ? ` · último stint V${lastStop}→` : ""} · {f1(toFinish)} L</span></div>}
          </div>
        </>
      )}

      <div className="pb-plan__margin">
        <span className="pb-lbl">Margen de seguridad</span>
        <button type="button" onClick={() => setSafetyLaps(margin - 0.25)} aria-label="Menos margen">−</button>
        <b className="pb-num">{margin.toFixed(2)} v</b>
        <button type="button" onClick={() => setSafetyLaps(margin + 0.25)} aria-label="Más margen">+</button>
      </div>
    </div>
  );
};
