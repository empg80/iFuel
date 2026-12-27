// src/FreeLayout.tsx
import { primaryScreen } from "./utils/position";
import React from "react";
import type { IfuelState } from "./useIfuelWebSocket";
import type { StandingsRow } from "./types/standings";
import { useOverlayState } from "./contexts/useOverlayState";
import { FuelWidgetContainer } from "./components/FuelWidgetContainer";
import { RelativeWidgetContainer } from "./components/StandingBattleWidgetContainer";
import { PitHelperPanel } from "./components/PitHelperPanel";
import { FastTrafficBanner } from "./components/FastTrafficBanner";
import { YellowFlagWidgetContainer } from "./components/YellowFlagWidgetContainer";
import { RejoinWidget } from "./components/RejoinWidget";
import { EngineerBadge } from "./components/EngineerBadge";
import { EngineerWave } from "./components/EngineerWave";
import { PitClearAirWidgetContainer } from "./components/PitClearAirWidgetContainer";
import { FreeInfoWidgets } from "./components/FreeInfoWidgets";
import { QuickWidgetPanel } from "./components/QuickWidgetPanel";
import { RaceStandingsWidgetContainer } from "./components/RaceStandingsWidgetContainer";

type ServerStatus = "connected" | "connecting" | "disconnected";

type FreeLayoutProps = {
  state: IfuelState | null;
  raceStandingsRows: StandingsRow[];
  isConnected: boolean;
  sendMessage: (msg: unknown) => void;
  serverStatus: ServerStatus;
  layoutMode?: "free" | "pitboard" | "replay";
};

export const FreeLayout: React.FC<FreeLayoutProps> = ({
  state,
  raceStandingsRows,
  isConnected,
  sendMessage,
  serverStatus,
  layoutMode,
}) => {
  const { overlayActive, widgetsLocked, hideOutOfCar } = useOverlayState();
  // Overlay bloqueado: los widgets solo se ven con el coche en pista. Se oculta con 1 s de retraso para no parpadear.
  const inCar = serverStatus === "connected" && !!state && !state.isInGarage && !state.isReplayPlaying;
  const [shownInCar, setShownInCar] = React.useState(inCar);
  React.useEffect(() => {
    if (inCar) { setShownInCar(true); return; }
    const t = setTimeout(() => setShownInCar(false), 1000);
    return () => clearTimeout(t);
  }, [inCar]);
  const editingOverlay = !!overlayActive && !widgetsLocked;
  const hidden = !!overlayActive && widgetsLocked && hideOutOfCar !== false && layoutMode !== "replay" && !shownInCar;

  let label: string;

  if (serverStatus === "connected") {
    label = state ? "SERVER ON" : "WAITING FOR SESSION";
  } else if (serverStatus === "connecting") {
    label = "SERVER CONNECTING";
  } else {
    label = "SERVER OFF";
  }

  if (hidden) return <div className="app-root app-root--free"><QuickWidgetPanel /></div>;

  // En triple pantalla los botones y el estado van en la esquina del monitor elegido, no de la ventana (que puede tener zonas vacías)
  const scr = primaryScreen();
  const ctlStyle = scr ? { top: scr.y + 46, right: window.innerWidth - (scr.x + scr.width) + 16 } : undefined;
  const statusStyle = scr ? { top: scr.y + 10, right: window.innerWidth - (scr.x + scr.width) + 10 } : undefined;

  return (
    <div className="app-root app-root--free">
      <QuickWidgetPanel />
      {editingOverlay && (
        <>
          <div className="edit-mode-frame" />
          <div className="edit-mode-banner">
            EDIT MODE · drag the widgets · Ctrl+Shift+L to lock (click-through)
          </div>
        </>
      )}
      <div className="free-controls" data-clickable style={ctlStyle}>
        <button
          type="button"
          className={`free-controls__btn${widgetsLocked ? "" : " free-controls__btn--on"}`}
          onClick={() => void window.ifuelOverlay?.updateState?.({ widgetsLocked: !widgetsLocked })}
          title={widgetsLocked ? "Widgets bloqueados: clic para desbloquear y moverlos" : "Widgets desbloqueados: clic para bloquear"}
          aria-label={widgetsLocked ? "Desbloquear widgets" : "Bloquear widgets"}
        >
          <span aria-hidden="true">{widgetsLocked ? "🔒" : "🔓"}</span>
        </button>
        <button
          type="button"
          className="free-controls__btn"
          onClick={() => void window.ifuelOverlay?.updateState?.({ layoutMode: "pitboard", widgetsLocked: true })}
          title="Cambiar al layout Pitboard" aria-label="Cambiar al layout Pitboard"
        >
          <span aria-hidden="true">▦</span>
        </button>
      </div>
      <div className={`server-status server-status--${serverStatus}`} style={statusStyle}>
        {label}
      </div>

      <FuelWidgetContainer
        state={state}
        isConnected={isConnected}
        sendMessage={sendMessage}
      />
      <RelativeWidgetContainer state={state} isConnected={isConnected} />
      <FastTrafficBanner state={state} />
      <PitHelperPanel helper={state?.pitHelper} />
      <RejoinWidget rejoin={state?.rejoin} />
      <EngineerBadge />
      <EngineerWave />
      <YellowFlagWidgetContainer state={state} isConnected={isConnected} />

      {layoutMode !== "replay" && (
        <RaceStandingsWidgetContainer
          state={state}
          raceStandingsRows={raceStandingsRows}
          isConnected={isConnected}
        />
      )}

      {layoutMode !== "replay" && <FreeInfoWidgets state={state} rows={raceStandingsRows} />}

      <PitClearAirWidgetContainer
        pitClearAir={state?.pitClearAir ?? null}
        isConnected={isConnected}
        lapNumber={state?.lapNumber ?? null}
        earliestPitLap={state?.earliestPitLap ?? null}
      />
    </div>
  );
};
