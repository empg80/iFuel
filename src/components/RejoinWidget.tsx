import React from "react";
import { useDraggableWidget } from "../hooks/useDraggableWidget";
import { REJOIN_HORIZON_S, type Rejoin } from "../types/rejoin";
import { rejoinView } from "../utils/rejoinText";

type Props = { rejoin: Rejoin | null | undefined };

/** Fuera de pista: un color, una palabra y un número. La franja inferior muestra los próximos 12 s (rojo = pasa un coche). */
export const RejoinWidget: React.FC<Props> = ({ rejoin }) => {
  const { style, onMouseDown: down, ghost } = useDraggableWidget("ifuel-pos-rejoin", { x: 760, y: 170 }, true);
  if (!rejoin) {
    if (!ghost) return null;
    return <div className="rejoin rejoin--ghost" style={style} onMouseDown={down}>Rejoin (arrastra para mover)</div>;
  }
  const v = rejoinView(rejoin);
  return (
    <div className="rejoin" data-s={rejoin.state} style={style} onMouseDown={down} role="status" aria-live="polite">
      <div className="rejoin__top">
        <div className="rejoin__big">{v.num ?? v.glyph}{v.unit && <small>{v.unit}</small>}</div>
        <div className="rejoin__txt">
          <div className="rejoin__word">{v.word}</div>
          <div className="rejoin__sub">{v.sub}</div>
        </div>
      </div>
      <div className="rejoin__bar">
        <em />
        {rejoin.danger.map((d, i) => (
          <i key={i} style={{ left: `${(d.from / REJOIN_HORIZON_S) * 100}%`, width: `${((d.to - d.from) / REJOIN_HORIZON_S) * 100}%` }} />
        ))}
      </div>
    </div>
  );
};
