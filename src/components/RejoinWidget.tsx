import React from "react";
import { useOverlayState } from "../contexts/useOverlayState";
import { REJOIN_HORIZON_S, type Rejoin } from "../types/rejoin";
import { rejoinView } from "../utils/rejoinText";
import { FloatingWidget } from "./FloatingWidget";

type Props = { rejoin: Rejoin | null | undefined };

// Ejemplo que se muestra con los widgets desbloqueados para poder colocarlo
const DEMO: Rejoin = { state: "wait", carNum: "27", etaSec: 4, waitSec: 4, freeSec: 5, danger: [{ from: 0, to: 4 }, { from: 9, to: 10.6 }] };

/** Fuera de pista: un color, una palabra y un número. La franja inferior muestra los próximos 12 s (rojo = pasa un coche). */
export const RejoinWidget: React.FC<Props> = ({ rejoin }) => {
  const o = useOverlayState();
  const demo = !rejoin && o.widgetsLocked === false && (o.showAllWidgets ?? true);
  const r = rejoin ?? (demo ? DEMO : null);
  const v = r ? rejoinView(r) : null;
  return (
    <FloatingWidget id="rejoin" visible={!!r && (o.rejoinVisible ?? true)} scale={o.rejoinScale ?? 1} defaultPos={{ x: 760, y: 170 }}>
      {r && v && (
        <div className="rejoin" data-s={r.state} role="status" aria-live="polite">
          <div className="rejoin__top">
            <div className="rejoin__big">{v.num ?? v.glyph}{v.unit && <small>{v.unit}</small>}</div>
            <div className="rejoin__txt">
              <div className="rejoin__word">{v.word}</div>
              <div className="rejoin__sub">{demo ? "Ejemplo · arrástralo" : v.sub}</div>
            </div>
          </div>
          <div className="rejoin__bar">
            <em />
            {r.danger.map((d, i) => (
              <i key={i} style={{ left: `${(d.from / REJOIN_HORIZON_S) * 100}%`, width: `${((d.to - d.from) / REJOIN_HORIZON_S) * 100}%` }} />
            ))}
          </div>
        </div>
      )}
    </FloatingWidget>
  );
};
