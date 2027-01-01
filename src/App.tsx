// App.tsx
import React from "react";
import { useIfuelWebSocket } from "./useIfuelWebSocket";
import { useOverlayState } from "./contexts/useOverlayState";
import { useApplyPitBoardLayout } from "./contexts/useApplyPitBoardLayout";
import { useSpotter } from "./spotter/useSpotter";
import { useEngineer } from "./engineer/useEngineer";
import { useClickableControls } from "./contexts/useClickableControls";
import { FreeLayout } from "./FreeLayout";
import { PitboardLayout } from "./PitboardLayout";
import { ReplayNotice } from "./ReplayNotice";

const App: React.FC = () => {
  const { state, isConnected, sendMessage, serverStatus, raceStandingsRows } =
    useIfuelWebSocket("ws://127.0.0.1:7071/ifuel");

  const { layoutMode } = useOverlayState();
  const mode = layoutMode ?? "free";

  useApplyPitBoardLayout();
  useClickableControls();
  useSpotter(state);
  useEngineer(state);

  // En modo replay la retransmisión vive en su propia ventana: esta solo muestra el aviso (sin widgets del layout
  // libre, que con una ventana pequeña se recolocarían y estropearían las posiciones guardadas).
  if (mode === "replay") return <ReplayNotice />;

  // Pitboard sin iRacing: el Planificador (y el Análisis) no necesitan telemetría; se puede abrir y usar sin sesión
  if (!state && mode === "pitboard") {
    return <PitboardLayout state={null} raceStandingsRows={raceStandingsRows} isConnected={isConnected} sendMessage={sendMessage} />;
  }

  // Fallback mientras no haya estado de telemetría
  if (!state) {
    return (
      <div style={{ color: "white", padding: 16 }}>
        iFuel cargado – esperando datos de telemetría…
        <br />
        Estado servidor: {serverStatus}
        <br />
        Para usar el Planificador sin iRacing: menú Disposición → PitBoard.
      </div>
    );
  }

  if (mode === "pitboard") {
    return (
      <PitboardLayout
        state={state}
        raceStandingsRows={raceStandingsRows}
        isConnected={isConnected}
        sendMessage={sendMessage}
      />
    );
  }

  return (
    <FreeLayout
      state={state}
      raceStandingsRows={raceStandingsRows}
      isConnected={isConnected}
      sendMessage={sendMessage}
      serverStatus={serverStatus}
      layoutMode={mode}
    />
  );
};

export default App;
