import React from "react";
import type { IfuelState } from "../../useIfuelWebSocket";
import { deltaStr, lapStr } from "./fmt";

/** Últimas vueltas: tiempo, diferencia con tu mejor y combustible gastado (lo único que iRacing da en directo; el desgaste de neumáticos solo se lee en boxes). */
export const LastLapsCard: React.FC<{ state: IfuelState | null }> = ({ state }) => {
  const laps = [...(state?.lapHistoryLast5 ?? [])].reverse();
  const best = state?.myBestLapTime ?? null;
  const avg = state?.fuelAvg ?? null;
  return (
    <div className="pb-panel pb-lastlaps">
      <span className="pb-lbl">Últimas vueltas</span>
      {laps.length === 0 ? (
        <div className="pb-lastlaps__empty">Aparecen al completar vueltas</div>
      ) : (
        <div className="pb-lastlaps__list">
          {laps.map((l, i) => {
            const isBest = best != null && Math.abs(l.lapTime - best) < 0.0005;
            const d = best != null ? l.lapTime - best : null;
            const fuelCls = avg != null && l.fuelUsed > avg * 1.03 ? "pb-warn" : avg != null && l.fuelUsed < avg * 0.97 ? "pb-good" : "";
            return (
              <div key={l.lapNumber} className={`pb-lastlaps__row${i === 0 ? " is-last" : ""}`}>
                <span className="pb-lastlaps__n">V{l.lapNumber}</span>
                <b className={`pb-num ${isBest ? "pb-best" : ""}`}>{lapStr(l.lapTime)}</b>
                <span className={`pb-num ${d != null && d > 0.0005 ? "pb-bad" : "pb-good"}`}>{isBest ? "mejor" : deltaStr(d)}</span>
                <span className={`pb-num ${fuelCls}`}>{l.fuelUsed.toFixed(2)}<small> L</small></span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
