// src/PitboardLayout.tsx — pitboard para el monitor secundario (1280×800)
// Zonas: cabecera · franja de avisos · standings | plan de parada + neumáticos | rivales + radar
import React, { useEffect, useState } from "react";
import type { IfuelState } from "./useIfuelWebSocket";
import type { StandingsRow } from "./types/standings";
import { RaceStandingsWidgetContainer } from "./components/RaceStandingsWidgetContainer";
import { PitboardHeader } from "./components/pitboard/PitboardHeader";
import { EngineerPill } from "./components/EngineerBadge";
import { AlertStrip } from "./components/pitboard/AlertStrip";
import { LastLapsCard } from "./components/pitboard/LastLapsCard";
import { TrackBar } from "./components/pitboard/TrackBar";
import { PitPlanCard } from "./components/pitboard/PitPlanCard";
import { RaceRulesCard } from "./components/pitboard/RaceRulesCard";
import { TyresStrip } from "./components/pitboard/TyresStrip";
import { RivalsRow } from "./components/pitboard/RivalsRow";
import { CarSettings } from "./components/pitboard/CarSettings";
import { StintPlannerCard } from "./components/pitboard/StintPlannerCard";
import { DashboardFit } from "./components/pitboard/DashboardFit";
import { PitHelperPanel } from "./components/PitHelperPanel";
import { AnalysisView } from "./components/pitboard/AnalysisView";
import { pitCall } from "./utils/pitCall";
import { pitboardAlert } from "./utils/pitboardAlert";
import { pitboardScale } from "./utils/fitScale";

type PbView = "strategy" | "dashboard" | "planner" | "analysis";

type PitboardLayoutProps = {
  state: IfuelState | null;
  raceStandingsRows: StandingsRow[];
  isConnected: boolean;
  sendMessage: (msg: unknown) => void;
};

export const PitboardLayout: React.FC<PitboardLayoutProps> = ({ state, raceStandingsRows, isConnected }) => {
  const [view, setView] = useState<PbView>(() => {
    try {
      const v = localStorage.getItem("ifuel-pb-view");
      const stored: PbView = v === "dashboard" || v === "planner" || v === "analysis" ? v : "strategy";
      // sin telemetría (iRacing cerrado) Estrategia y Dashboard están vacíos: se abre el Planificador
      return !state && (stored === "strategy" || stored === "dashboard") ? "planner" : stored;
    } catch { return state ? "strategy" : "planner"; }
  });
  // Se adapta al monitor: diseño base 1280×800, ampliado en pantallas mayores
  const [win, setWin] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const on = () => setWin({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const scale = pitboardScale(win.w, win.h);
  const fitStyle: React.CSSProperties = { position: "fixed", left: 0, top: 0, margin: 0, width: win.w / scale, height: win.h / scale, transform: `scale(${scale})`, transformOrigin: "0 0" };
  const pick = (v: PbView) => { setView(v); try { localStorage.setItem("ifuel-pb-view", v); } catch { /* en memoria */ } };
  const me = state?.playerCarNumber ?? null;
  const myRow = me != null ? raceStandingsRows.find((r) => String(r.carNumber) === me) : undefined;
  const remain = state?.sessionLapsRemainEx ?? null;
  const lap = state?.lapNumber ?? null;
  const lapsTotal = lap != null && remain != null && remain >= 0 && remain < 32767 ? lap + remain : null;
  const timed = lapsTotal == null;
  const car = state?.carData ?? null;
  const flags = state?.sessionFlags ?? 0;

  const call = pitCall(state?.pitClearAir ?? undefined, lap);
  const alert = pitboardAlert({
    pitHelper: state?.pitHelper ?? null,
    myPenalty: myRow?.penalty ?? null,
    yellow: state?.yellowWarning ?? null,
    fastTraffic: state?.fastTraffic ?? null,
    classNames: state?.classNames,
    weatherState: state?.weather?.state ?? null,
    call,
    fuelCritical: state?.fuelPlan?.status === "critical",
    lastLap: (flags & 0x2) !== 0 || remain === 1,
    checkered: (flags & 0x1) !== 0,
    refuelL: state?.estRefuel ?? null,
  });
  const y = state?.yellowWarning;
  const center =
    y?.active && y.distanceMeters != null && y.distanceMeters > 0 && y.distanceMeters <= 1200
      ? { label: y.type === "debris" ? "Debris" : y.type === "incident" ? "Coche parado" : "Amarilla", value: `${Math.round(y.distanceMeters / 10) * 10} m`, sub: "por delante" }
      : null;

  return (
    <div className="pitboard-layout pb-root app-root--free" style={fitStyle}>
      <div className="pb-tabs" role="tablist" aria-label="Vista del pitboard">
        {([["strategy", "Estrategia"], ["dashboard", "Dashboard"], ["planner", "Planificador"], ["analysis", "Análisis"]] as const).map(([v, l]) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? "on" : ""} onClick={() => pick(v)}>{l}</button>
        ))}
        <EngineerPill />
      </div>
      <div className="pb-area-head">
        <PitboardHeader
          position={myRow?.position ?? null}
          totalCars={raceStandingsRows.length || null}
          timeRemain={state?.sessionTimeRemain != null && state.sessionTimeRemain > 0 && state.sessionTimeRemain < 90000 ? state.sessionTimeRemain : null}
          lapsRemain={!timed ? remain : null}
          lap={lap}
          lapsTotal={lapsTotal}
          lastLap={state?.lapTime ?? null}
          bestLap={state?.myBestLapTime ?? null}
          delta={car?.delta ?? null}
          sectors={car?.sectors ?? []}
          record={state?.trackHistory?.best?.race ?? state?.trackHistory?.best?.quali ?? state?.trackHistory?.best?.practice ?? null}
          incidents={myRow?.incidents ?? null}
        />
      </div>
      <div className="pb-area-alert">
        <AlertStrip
          alert={alert}
          weather={state?.weather}
          rainChance={state?.rainChance ?? null}
          trackTemp={state?.trackTemp ?? null}
          airTemp={state?.airTemp ?? null}
          sessionFlags={flags}
        />
      </div>
      {view === "strategy" && !state?.pitHelper && (
        <div className="pb-area-bar">
          <TrackBar
            cars={state?.cars ?? []}
            myPct={state?.lapDistPct ?? null}
            classColorIndexById={state?.classColorIndexById}
            sectorStarts={car?.sectorStarts}
            trackTemp={state?.trackTemp ?? null}
            airTemp={state?.airTemp ?? null}
            rainChance={state?.rainChance ?? null}
            center={center}
          />
        </div>
      )}
      {view === "dashboard" && <div className="pb-view"><DashboardFit state={state} /></div>}
      {view === "planner" && <div className="pb-view"><StintPlannerCard state={state} /></div>}
      {view === "analysis" && <div className="pb-view"><AnalysisView /></div>}
      {view === "strategy" && (
        <>
      <div className="pb-area-standings pitboard-widget">
        <RaceStandingsWidgetContainer variant="pitboard" state={state} raceStandingsRows={raceStandingsRows} isConnected={isConnected} />
      </div>
      <div className="pb-col pb-col--mid">
        <PitPlanCard state={state} />
      </div>
      <div className="pb-col pb-col--right">
        {state?.pitHelper ? (
          <div className="pb-pithelper"><PitHelperPanel helper={state.pitHelper} variant="pitboard" /></div>
        ) : (
          <>
            <RivalsRow ahead={state?.relativeAhead ?? null} behind={state?.relativeBehind ?? null} cls={state?.classColorIndexById} />
            <LastLapsCard state={state} />
            <TyresStrip tyres={car?.tyres ?? null} compound={car?.compound ?? null} />
            <CarSettings car={car} />
          </>
        )}
        <RaceRulesCard state={state} />
      </div>
        </>
      )}
    </div>
  );
};
