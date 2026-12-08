import React from "react";
import type { CompactCar } from "../../types/car";

type Props = {
  cars: CompactCar[];
  myPct: number | null;
  classColorIndexById?: Record<number, number>;
  sectorStarts?: number[];
  trackTemp?: number | null;
  airTemp?: number | null;
  rainChance?: number | null;
  /** Dato destacado (p. ej. distancia al debris) que sustituye a las temperaturas */
  center?: { label: string; value: string; sub?: string; tone?: "warn" | "bad" } | null;
};

// Dejar un margen en los extremos para que los puntos de meta no se corten
const pos = (pct: number) => `${2 + Math.min(1, Math.max(0, pct)) * 96}%`;

/** El circuito como una recta: la meta está en los dos extremos; al llegar al final de la línea un coche cruza meta y vuelve al inicio. */
export const TrackBar: React.FC<Props> = ({ cars, myPct, classColorIndexById, sectorStarts, center }) => {
  const starts = sectorStarts && sectorStarts.length >= 2 ? sectorStarts : [0];
  return (
    <div className="pb-panel pb-trackbar">
      <div className="pb-trackbar__line">
        <i className="pb-trackbar__sf pb-trackbar__sf--start" />
        <i className="pb-trackbar__sf pb-trackbar__sf--end" />
        {starts.length >= 2 && starts.map((s, i) => {
          const to = starts[i + 1] ?? 1;
          return (
            <React.Fragment key={i}>
              <span className="pb-trackbar__sec" style={{ left: pos(s), width: `${(to - s) * 96}%` }}>S{i + 1}</span>
              {i > 0 && <i className="pb-trackbar__tick" style={{ left: pos(s) }} />}
            </React.Fragment>
          );
        })}
        {cars.map((c, i) => {
          const k = c[4] != null ? (classColorIndexById?.[c[4]] ?? 0) : 0;
          return <i key={i} className={`pb-bar-dot pb-dot--${k % 6}`} style={{ left: pos(c[1]), opacity: c[5] ? 0.4 : 1 }} />;
        })}
        {myPct != null && myPct >= 0 && <i className="pb-bar-dot pb-bar-dot--me" style={{ left: pos(myPct) }} />}
      </div>
      {center && (
        <div className="pb-trackbar__info">
          <span className={center.tone === "bad" ? "pb-bad" : "pb-warn"}><small>{center.label}</small> <b className="pb-num">{center.value}</b>{center.sub ? <small> {center.sub}</small> : null}</span>
        </div>
      )}
    </div>
  );
};
