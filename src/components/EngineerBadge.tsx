import React from "react";
import { useOverlayState } from "../contexts/useOverlayState";
import { useEngineerStatus } from "../engineer/useEngineerStatus";
import { FloatingWidget } from "./FloatingWidget";

/** Píldora de estado: ingeniero activo, sin botón asignado o escuchando. */
export const EngineerPill: React.FC<{ className?: string }> = ({ className = "" }) => {
  const { enabled, bindings, listening } = useEngineerStatus();
  if (!enabled) return null;
  const state = listening ? "listen" : bindings === 0 ? "warn" : "on";
  const text = listening ? "Escuchando…" : "Ingeniero activo";
  const sub = listening ? "suelta el botón al terminar" : bindings === 0 ? "sin botón asignado" : "mantén el botón para hablar";
  return (
    <div className={`eng-pill ${className}`} data-s={state} role="status" aria-live="polite">
      <i className="eng-pill__dot" />
      <span className="eng-pill__txt"><b>{text}</b><small>{sub}</small></span>
    </div>
  );
};

/** Indicador flotante del layout libre (se puede ocultar y mover como los demás widgets). */
export const EngineerBadge: React.FC = () => {
  const o = useOverlayState() as { engineerEnabled?: boolean; engineerBadgeVisible?: boolean; engineerBadgeScale?: number; widgetsLocked?: boolean };
  return (
    <FloatingWidget id="engineer" visible={!!o.engineerEnabled && (o.engineerBadgeVisible ?? true)} scale={o.engineerBadgeScale ?? 1} defaultPos={{ x: 20, y: 120 }}>
      <EngineerPill />
    </FloatingWidget>
  );
};
