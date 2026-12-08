import { shortDriverName } from "../utils/driverName";
import React from "react";
// components/RaceStandingsWidget.tsx
import clsx from "clsx";
import type { RaceStandingsWidgetProps, StandingsRow } from "../types/standings";
import { formatLapTimeSeconds } from "../utils/relativeFormat";
import { fitStandings } from "../utils/standingsFilter";
import { tireChip } from "../utils/tireChip";
import { projectIRatingDeltas, sofByClass } from "../utils/irating";
import { licenseBadge } from "../utils/licenseBadge";

/** Distancia al coche de delante de la misma clase: "+1.234", "+1L" si va doblado, "—" para el primero. */
function formatInterval(row: StandingsRow, ahead: StandingsRow | undefined): string {
  if (!ahead) return "—";
  // Con la distancia total al líder (en vueltas) el hueco con el coche de tu clase es exacto aunque el líder general doble a uno y no al otro
  if (row.gapLaps != null && ahead.gapLaps != null && row.refLap) {
    const d = row.gapLaps - ahead.gapLaps;
    if (d < -0.02) return "--";
    const laps = Math.floor(d + 0.02);
    if (laps >= 1) return `+${laps}L`;
    const g = Math.max(0, d) * row.refLap;
    return `+${g < 100 ? g.toFixed(1) : Math.round(g)}`;
  }
  if (row.lapsDown !== ahead.lapsDown) {
    const d = row.lapsDown - ahead.lapsDown;
    return d > 0 ? `+${d}L` : "—";
  }
  if (row.gapToLeader == null || ahead.gapToLeader == null) return "--";
  const g = row.gapToLeader - ahead.gapToLeader;
  if (!(g >= 0)) return "--";
  return `+${g < 100 ? g.toFixed(1) : Math.round(g)}`;
}

const PENALTY: Record<string, { txt: string; mark: string; cls: string; title: string }> = {
  black: { mark: "⚑", txt: "⚑ NEGRA", cls: "black", title: "Bandera negra (sanción)" },
  dq: { mark: "DQ", txt: "DQ", cls: "black", title: "Descalificado" },
  repair: { mark: "⚑", txt: "⚑ NARANJA", cls: "repair", title: "Bandera naranja: reparar" },
  warn: { mark: "!", txt: "⚑ AVISO", cls: "warn", title: "Bandera negra y blanca: aviso" },
};

function formatPit(sec: number | null): string {
  if (sec == null) return "--.-";
  return sec.toFixed(1);
}

/** Anima los cambios de fila (FLIP) y destella en verde/rojo al ganar o perder posición. */
function useRowMotion(root: React.RefObject<HTMLDivElement | null>, rows: StandingsRow[]) {
  const tops = React.useRef(new Map<string, number>());
  const poss = React.useRef(new Map<string, number>());
  React.useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const nextTops = new Map<string, number>();
    const nextPos = new Map<string, number>();
    const byCar = new Map(rows.map((r) => [r.carNumber, r.position]));
    el.querySelectorAll<HTMLElement>("[data-car]").forEach((node) => {
      const car = node.dataset.car ?? "";
      const top = node.offsetTop;
      nextTops.set(car, top);
      const pos = byCar.get(car);
      if (pos != null) nextPos.set(car, pos);
      if (reduce) return;
      const prevTop = tops.current.get(car);
      if (prevTop != null && prevTop !== top && Math.abs(prevTop - top) < 600) {
        node.animate([{ transform: `translateY(${prevTop - top}px)` }, { transform: "translateY(0)" }], { duration: 380, easing: "cubic-bezier(.2,.8,.2,1)" });
      }
      const prevPos = poss.current.get(car);
      if (prevPos != null && pos != null && prevPos !== pos) {
        const rgb = pos < prevPos ? "67,230,160" : "255,77,94";
        node.animate([{ boxShadow: `inset 0 0 0 999px rgba(${rgb},.38)` }, { boxShadow: `inset 0 0 0 999px rgba(${rgb},0)` }], { duration: 1100, easing: "ease-out" });
      }
    });
    tops.current = nextTops;
    poss.current = nextPos;
  }, [root, rows]);
}

export function RaceStandingsWidget({
  rows,
  myCarNumber,
  classColorIndexById,
  classNames,
  clock,
  maxRows,
  showSof = false,
  showIRatingDelta = false,
}: RaceStandingsWidgetProps) {
  // Top 10 de cada clase + 3 por delante y 3 por detrás de ti si no estás entre ellos
  const groups = fitStandings(rows, myCarNumber, maxRows);
  const multi = groups.length > 1;
  const sofs = showSof ? sofByClass(rows) : null;
  const deltas = showIRatingDelta ? projectIRatingDeltas(rows) : null;
  const singleSof = !multi && sofs ? sofs.get(groups[0]?.classId ?? -1) ?? null : null;
  const tableRef = React.useRef<HTMLDivElement>(null);
  useRowMotion(tableRef, rows);
  const classLists = new Map<number, StandingsRow[]>();
  for (const r of [...rows].sort((a, b) => a.position - b.position)) {
    const l = classLists.get(r.classId) ?? [];
    l.push(r);
    classLists.set(r.classId, l);
  }

  return (
    <div className={clsx("widget race-standings-widget", multi && "race-standings-widget--multi")}>
      <div className="race-standings__head">
        <div className="widget__header">STANDINGS</div>
        {clock ? (
          <div className="race-standings__clock" data-low={clock.low ? "1" : "0"}>
            <span className="race-standings__clock-time">{clock.time}</span>
            <span className="race-standings__clock-cap">{clock.cap}</span>
            {clock.extra && <span className="race-standings__clock-extra">{clock.extra}</span>}
          </div>
        ) : null}
      </div>
      <div ref={tableRef} className={clsx("race-standings__table", multi && "race-standings__table--multi")}>
        <div className="race-standings__row race-standings__row--header">
          <span>POS</span>
          {multi && <span>CLS</span>}
          <span>#</span>
          <span>DRIVER{singleSof != null && <b className="race-standings__sof" title="Strength of field: fuerza media de la parrilla"> · SOF {singleSof}</b>}</span>
          <span>TYRE</span>
          <span title="Licencia + Safety Rating | iRating">SR · iR</span>
          <span>BEST LAP</span>
          <span>GAP</span>
          <span className="race-standings__h-stint">STINT</span>
          <span className="race-standings__h-pit">LAST PIT</span>
        </div>

        {groups.map((g) => {
          const rawIndex = classColorIndexById[g.classId] ?? 0;
          const classColorIndex = rawIndex % 6;
          return (
            <div key={g.classId} className="race-standings__group">
              {multi && (
                <div className={clsx("race-standings__class", `race-standings__class--${classColorIndex}`)}>
                  <span className="race-standings__class-name">
                    {(classNames?.[g.classId] ?? `CLASS ${classColorIndex + 1}`).toUpperCase()}
                  </span>
                  <span className="race-standings__class-count">
                    {sofs?.get(g.classId) != null ? `SOF ${sofs.get(g.classId)} · ` : ""}{g.total} {g.total === 1 ? "car" : "cars"}
                  </span>
                </div>
              )}
              {g.items.map((item, i) => {
                if (item.kind === "gap") {
                  return (
                    <div key={`gap-${g.classId}-${i}`} className="race-standings__gap" aria-hidden="true">
                      ··· {item.hidden} more
                    </div>
                  );
                }
                const row = item.row;
                // Coche de delante en su clase (aunque no se muestre, p. ej. tras un hueco)
                const ahead = item.classPos > 1 ? classLists.get(g.classId)?.[item.classPos - 2] : undefined;
                const isMe = row.carNumber === myCarNumber;
                const myPos = g.items.find((it) => it.kind === "row" && it.row.carNumber === myCarNumber);
                const far = !isMe && myPos?.kind === "row" && Math.abs(item.classPos - myPos.classPos) > 2 && item.classPos > 3;
                return (
                  <div
                    key={row.carNumber}
                    data-car={row.carNumber}
                    className={clsx(
                      "race-standings__row",
                      `race-standings__row--class-${classColorIndex}`,
                      isMe && "race-standings__row--me",
                      far && "race-standings__row--far",
                    )}
                  >
                    <span className="race-standings__cell race-standings__cell--pos">{row.position}</span>
                    {multi && (
                      <span className={clsx("race-standings__cell race-standings__cell--cls", `race-standings__cls--${classColorIndex}`)}>
                        {item.classPos}
                      </span>
                    )}
                    <span className="race-standings__cell race-standings__cell--car">
                      <span className={clsx("class-badge", `class-badge--${classColorIndex}`, (row.inPit || row.penalty) && "class-badge--flag")}>
                        <b>{row.carNumber}</b>
                        {row.inPit && <i className="race-standings__mark race-standings__mark--pit" title="En boxes">PIT</i>}
                        {row.penalty && <i className={clsx("race-standings__mark", `race-standings__mark--${PENALTY[row.penalty].cls}`)} title={PENALTY[row.penalty].title}>{PENALTY[row.penalty].mark}</i>}
                      </span>
                    </span>
                    <span className="race-standings__cell race-standings__cell--driver">
                      {isMe && <span className="race-standings__me-mark" aria-hidden="true">▶</span>}
                      <span className="race-standings__name">{shortDriverName(row.driverName)}</span>
                    </span>
                    <span className="race-standings__cell race-standings__cell--tyre">
                      {(() => {
                        const t = tireChip(row.tire, row.tireName);
                        return t ? <span className={clsx("race-standings__tyre", `race-standings__tyre--${t.kind}`)} title={t.title}>{t.letter}</span> : <span className="race-standings__tyre race-standings__tyre--none" title="Sin dato de neumático (coche fuera de pista, desconectado o sin salir)">–</span>;
                      })()}
                    </span>
                    <span className="race-standings__cell race-standings__cell--ir">
                      {(() => {
                        const b = licenseBadge(row.licClass, row.safetyRating, row.licColor);
                        const ir = row.iRating != null ? (row.iRating >= 1000 ? `${(row.iRating / 1000).toFixed(1)}k` : String(row.iRating)) : "–";
                        return b
                          ? <span className="race-standings__lic" style={{ background: b.bg, color: b.fg }} title="Licencia y Safety Rating | iRating"><span>{b.text}</span><i>{ir}</i></span>
                          : <span className="race-standings__lic race-standings__lic--none">{ir}</span>;
                      })()}
                      {(() => {
                        const d = deltas?.get(row.carNumber);
                        if (d == null) return null;
                        return (
                          <span
                            className={clsx("race-standings__delta", d > 0 && "race-standings__delta--up", d < 0 && "race-standings__delta--down")}
                            title="Variación de iRating estimada si la carrera acabara ahora"
                          >
                            {d > 0 ? `+${d}` : d}
                          </span>
                        );
                      })()}
                    </span>
                    <span className="race-standings__cell race-standings__cell--best">
                      {formatLapTimeSeconds(row.bestLapTime)}
                    </span>
                    <span className="race-standings__cell race-standings__cell--gap">{formatInterval(row, ahead)}</span>
                    <span className="race-standings__cell race-standings__cell--stint">{row.stintLapCount}</span>
                    <span className="race-standings__cell race-standings__cell--pit">
                      {formatPit(row.lastPitDurationSeconds)}
                    </span>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
