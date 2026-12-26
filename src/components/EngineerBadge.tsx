import React from "react";
import { useOverlayState } from "../contexts/useOverlayState";
import { useEngineerStatus } from "../engineer/useEngineerStatus";
import { useVoiceUi } from "../engineer/voiceStatus";
import { FloatingWidget } from "./FloatingWidget";

/** Píldora de estado: ingeniero activo, sin botón asignado o escuchando. */
export const EngineerPill: React.FC<{ className?: string }> = ({ className = "" }) => {
  const { enabled, voice, bindings, listening } = useEngineerStatus();
  const ui = useVoiceUi();
  if (!enabled) return null;
  let state: "on" | "warn" | "listen" = listening ? "listen" : bindings === 0 ? "warn" : "on";
  let text = listening ? "Escuchando…" : "Ingeniero activo";
  let sub = listening ? "suelta el botón al terminar" : bindings === 0 ? "sin botón asignado" : voice ? "mantén el botón y habla" : "mantén el botón (voz desactivada)";
  if (voice && !listening) {
    if (ui.phase === "downloading") { state = "warn"; text = "Descargando voz…"; sub = ui.pct ? `${ui.pct} % · solo la primera vez` : "solo la primera vez"; }
    else if (ui.phase === "loading") { state = "warn"; text = "Cargando voz…"; sub = ui.message ? `${ui.message} · un momento` : "un momento"; }
    else if (ui.phase === "error") { state = "warn"; text = "Voz no disponible"; sub = (ui.message ?? "error").slice(0, 60); }
  }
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
