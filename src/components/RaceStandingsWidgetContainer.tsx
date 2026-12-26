import React, { useState, useRef, useEffect, useCallback } from "react";
import type { IfuelState } from "../useIfuelWebSocket";
import type { StandingsRow } from "../types/standings";
import { RaceStandingsWidget } from "./RaceStandingsWidget";
import { useOverlayState } from "../contexts/useOverlayState";
import { loadWidgetPosition, clampPosition, persistPosition } from "../utils/position";

const POS_KEY_STANDINGS = "ifuel-pos-standings";

// Recibe los datos del hook de App (una sola conexión WebSocket y un solo cálculo para toda la ventana)
type Props = {
  state: IfuelState | null;
  raceStandingsRows: StandingsRow[];
  isConnected: boolean;
  variant?: "free" | "pitboard";
};

// Con pocos coches las filas se estiran para llenar el panel, pero sin pasar de esta altura (antes 52 px: demasiado anchas)
const MAX_ROW_H = 32;

export const RaceStandingsWidgetContainer: React.FC<Props> = ({
  state,
  raceStandingsRows,
  isConnected,
  variant = "free",
}) => {

  const overlayState = useOverlayState();
  const standingsVisible = overlayState.standingsVisible ?? true;
  const widgetsLocked = overlayState.widgetsLocked ?? true;
  const standingsScale = overlayState.standingsScale ?? 1;

  const [position, setPosition] = useState(() =>
    loadWidgetPosition(POS_KEY_STANDINGS, { x: 440, y: 40 }),
  );

  // Pitboard: la tabla se recorta a las filas que caben en su celda (así nunca se corta por abajo)
  const boxRef = useRef<HTMLDivElement>(null);
  const [maxRows, setMaxRows] = useState<number | null>(null);

  const draggingRef = useRef(false);
  const dragOffsetRef = useRef({ x: 0, y: 0 });

  const isPitboard = variant === "pitboard";

  useEffect(() => {
    if (isPitboard) return;
    persistPosition(POS_KEY_STANDINGS, position);
  }, [position, isPitboard]);

  useEffect(() => {
    if (isPitboard) return;

    function handleMouseMove(e: MouseEvent) {
      if (!draggingRef.current) return;
      setPosition(
        clampPosition({
          x: e.clientX - dragOffsetRef.current.x,
          y: e.clientY - dragOffsetRef.current.y,
        }),
      );
    }

    function handleMouseUp() {
      if (draggingRef.current) draggingRef.current = false;
    }

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isPitboard]);

  // Altura real de una fila: depende de la escala de Windows y la tipografía (en la beta.77 se suponían 25,3 px y con
  // filas de 30 px se calculaban filas de más: con 19 coches la tuya quedaba cortada por abajo).
  const rowPitch = useRef(25.3); // altura natural de una fila (se mide una vez, sin estirar)
  const measured = useRef(false);
  const [rowH, setRowH] = useState(0);
  const recalc = useCallback(() => {
    const el = boxRef.current;
    if (!el) return;
    const data = Array.from(el.querySelectorAll<HTMLElement>(".race-standings__row:not(.race-standings__row--header)"));
    const table = el.querySelector<HTMLElement>(".race-standings__table");
    if (!data.length || !table) return;
    // El pitboard se escala con transform: las medidas de getBoundingClientRect salen multiplicadas por k
    const k = el.offsetWidth > 0 ? el.getBoundingClientRect().width / el.offsetWidth : 1;
    const rect = (n: HTMLElement) => {
      const cs = getComputedStyle(n);
      return n.getBoundingClientRect().height / k + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
    };
    // Primera medida (aún sin estirar): altura natural de la fila
    if (!measured.current) {
      const h = rect(data[0]);
      if (h > 14 && h < 80) { rowPitch.current = h; measured.current = true; }
    }
    // Límite real: el panel que contiene la clasificación (no el contenedor, que podría crecer con el contenido)
    const panel = el.closest<HTMLElement>(".pb-area-standings") ?? el;
    const pcs = getComputedStyle(panel);
    const limitBottom = Math.min(el.getBoundingClientRect().bottom, panel.getBoundingClientRect().bottom - (parseFloat(pcs.paddingBottom) || 0) * k - 2 * k);
    const availH = (limitBottom - el.getBoundingClientRect().top) / k;
    const OVERHEAD = 56; // cabecera de columnas y márgenes
    const next = Math.max(4, Math.floor((availH - OVERHEAD) / rowPitch.current));
    setMaxRows((prev) => (prev === next ? prev : next));

    // Reparto del hueco: lo que no son filas (cabecera, títulos de clase, "··· n more") se mide y el resto se divide
    const rowsTotal = data.reduce((sum, n) => sum + rect(n), 0);
    const last = data[data.length - 1].getBoundingClientRect();
    const tableTop = table.getBoundingClientRect().top;
    const fixed = (last.bottom - tableTop) / k - rowsTotal + 6; // 6 px de respiro inferior
    const avail = (limitBottom - tableTop) / k - 4;
    const per = (avail - fixed) / data.length; // altura que puede tener cada fila (con su margen)
    const margin = rect(data[0]) - data[0].getBoundingClientRect().height / k;
    const target = Math.max(rowPitch.current - margin, Math.min(MAX_ROW_H, Math.floor(per - margin)));
    // Comprobación final: si aun así se sale del panel (fuentes distintas, etc.), recorta filas o altura
    const over = (last.bottom - limitBottom) / k;
    if (over > 1) {
      if (target > rowPitch.current - margin + 1) { setRowH(Math.max(Math.floor(rowPitch.current - margin), target - Math.ceil(over / data.length))); return; }
      setMaxRows((m) => Math.max(4, (m ?? 4) - 1));
      return;
    }
    setRowH((prev) => (prev === target ? prev : target));
  }, []);

  useEffect(() => {
    const el = boxRef.current;
    if (!isPitboard || !el || typeof ResizeObserver === "undefined") return;
    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isPitboard, recalc]);

  // Al cambiar el número de coches o el recorte, volver a medir la fila real
  useEffect(() => {
    if (isPitboard) recalc();
  }, [isPitboard, recalc, raceStandingsRows.length, maxRows, rowH]);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (isPitboard) return;
      if (widgetsLocked) return;
      const target = e.target as HTMLElement;
      if (target.closest("button") || target.closest("input")) return;
      draggingRef.current = true;
      dragOffsetRef.current = {
        x: e.clientX - position.x,
        y: e.clientY - position.y,
      };
    },
    [isPitboard, widgetsLocked, position.x, position.y],
  );

  if (!standingsVisible) return null;

  // antes usabas relativeAhead.carNum
  // En directo "yo" es el coche del jugador (aunque la cámara apunte a otro); en replay, la cámara
  const myCarNumber = state?.isReplayPlaying
    ? String(state?.cameraCarNumber ?? "")
    : String(state?.playerCarNumber ?? state?.cameraCarNumber ?? "");

  const clock = (() => {
    const laps = state?.sessionLapsRemainEx ?? null;
    const t = state?.sessionTimeRemain ?? null;
    const hasLaps = laps != null && laps > 0 && laps < 10000;
    const hasTime = t != null && t > 0 && t < 86400 * 7;
    const lapsText = hasLaps ? `${laps} ${laps === 1 ? "LAP" : "LAPS"}` : "";
    if (hasTime) {
      const h = Math.floor(t / 3600);
      const m = Math.floor((t % 3600) / 60);
      const sec = Math.floor(t % 60);
      const pad = (n: number) => String(n).padStart(2, "0");
      const time = h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
      // Clasificación/práctica: tiempo Y vueltas (p. ej. 8:00 · 2 LAPS); carrera por tiempo: solo tiempo
      return { time, cap: "TIME LEFT", extra: hasLaps ? `${lapsText} LEFT` : undefined, low: t < 300 || (hasLaps && laps <= 1) };
    }
    if (hasLaps) return { time: String(laps), cap: laps === 1 ? "LAP LEFT" : "LAPS LEFT", low: laps <= 2 };
    return null;
  })();

  const classColorIndexById = state?.classColorIndexById ?? {};

  return (
    <div
      className={
        isPitboard
          ? "standings-widget-container pitboard-full"
          : "standings-widget-container"
      }
      style={
        isPitboard
          ? ({ "--pb-row-h": `${rowH}px` } as React.CSSProperties)
          : {
              left: position.x,
              top: position.y,
            }
      }
      onMouseDown={handleMouseDown}
      ref={boxRef}
    >
      <div
        style={
          isPitboard
            ? { height: "100%" }
            : { transform: `scale(${standingsScale ?? 1})` }
        }
      >
        <RaceStandingsWidget
          rows={raceStandingsRows}
          myCarNumber={myCarNumber}
          classColorIndexById={classColorIndexById}
          classNames={state?.classNames}
          clock={isPitboard ? null : clock}
          maxRows={isPitboard ? maxRows : null}
          showSof={/race/i.test(state?.sessionType ?? "")}
          showIRatingDelta={!!state?.raceRunning && (overlayState.standingsIrDelta ?? true)}
        />

        <div
          className={`standings-widget-status ${
            isConnected
              ? "standings-widget-status--connected"
              : "standings-widget-status--disconnected"
          }`}
        >
          STANDINGS {isConnected ? "ON" : "OFF"}
        </div>
      </div>
    </div>
  );
};
