import React from "react";
import { licenseBadge, formatIRating } from "../utils/licenseBadge";

type Lic = { iRating?: number | null; licClass?: string | null; safetyRating?: number | null; licColor?: string | null } | null | undefined;

/** Cápsula "licencia + SR | iRating" de un rival (misma pieza que la clasificación). Vacía si iRacing no da datos. */
export const DriverLic: React.FC<{ car: Lic; className?: string }> = ({ car, className }) => {
  const b = licenseBadge(car?.licClass, car?.safetyRating, car?.licColor);
  const hasIr = car?.iRating != null && car.iRating > 0;
  if (!b && !hasIr) return null;
  const title = "Licencia y Safety Rating | iRating";
  return b ? (
    <span className={`race-standings__lic driver-lic ${className ?? ""}`} style={{ background: b.bg, color: b.fg }} title={title}>
      <span>{b.text}</span>
      {hasIr && <i>{formatIRating(car?.iRating)}</i>}
    </span>
  ) : (
    <span className={`race-standings__lic race-standings__lic--none driver-lic ${className ?? ""}`} title="iRating">
      <i style={{ border: 0, padding: 0 }}>{formatIRating(car?.iRating)}</i>
    </span>
  );
};
