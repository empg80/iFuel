import React from "react";
import { useOverlayState } from "../contexts/useOverlayState";
import { clampPosition } from "../utils/position";
import "../styles/quickpanel.css";

type Key = "fuelVisible" | "dashVisible" | "standingBattleVisible" | "standingsVisible" | "driverVisible" | "weatherVisible" | "carVisible" | "yellowVisible" | "pitClearAirVisible" | "rejoinVisible";
const WIDGETS: { key: Key; label: string }[] = [
  { key: "fuelVisible", label: "Combustible" },
  { key: "dashVisible", label: "Dashboard de volante" },
  { key: "standingBattleVisible", label: "Relative / Standing" },
  { key: "standingsVisible", label: "Clasificación" },
  { key: "driverVisible", label: "Piloto" },
  { key: "weatherVisible", label: "Meteo" },
  { key: "carVisible", label: "Neumáticos / coche" },
  { key: "yellowVisible", label: "Banderas" },
  { key: "pitClearAirVisible", label: "Pit Clear Air" },
  { key: "rejoinVisible", label: "Rejoin" },
];
const POS_KEY = "ifuel-quick-pos";

function readPos(): { x: number; y: number } {
  try {
    const p = JSON.parse(localStorage.getItem(POS_KEY) ?? "null");
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return clampPosition(p);
  } catch { /* sin almacenamiento */ }
  return clampPosition({ x: 12, y: 12 }); // dentro de un monitor real (no en la zona muerta de la triple pantalla)
}

/** Botón flotante del overlay: abre un panel para mostrar/ocultar widgets y bloquear/editar, sin ir a la bandeja. */
export const QuickWidgetPanel: React.FC = () => {
  const st = useOverlayState();
  const [open, setOpen] = React.useState(false);
  const [pos, setPos] = React.useState(readPos);
  const drag = React.useRef<{ dx: number; dy: number; moved: boolean; sx: number; sy: number } | null>(null);
  if (!st.overlayActive || st.quickPanelVisible === false) return null;

  const set = (patch: Partial<IfuelOverlayState>) => {
    void window.ifuelOverlay?.updateState?.(patch as Record<string, unknown>);
  };
  const onDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, moved: false, sx: e.clientX, sy: e.clientY };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 5) return;
    d.moved = true;
    setPos(clampPosition({ x: e.clientX - d.dx, y: e.clientY - d.dy }));
  };
  const onUp = () => {
    const d = drag.current; drag.current = null;
    if (!d) return;
    if (d.moved) { try { localStorage.setItem(POS_KEY, JSON.stringify(pos)); } catch { /* ignorar */ } }
    else setOpen((o) => !o);
  };
  const locked = st.widgetsLocked !== false;

  return (
    <div className={`qw ${open ? "qw--open" : ""}`} style={{ left: pos.x, top: pos.y }} data-clickable>
      <button className="qw__btn" type="button" title="Widgets (clic: panel · arrastra: mover)"
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>iF</button>
      {open && (
        <div className="qw__panel" data-clickable>
          <div className="qw__title">Widgets</div>
          {WIDGETS.map((w) => (
            <label key={w.key} className="qw__row">
              <input type="checkbox" checked={st[w.key] !== false} onChange={(e) => set({ [w.key]: e.target.checked })} />
              <span>{w.label}</span>
            </label>
          ))}
          {(st.displayCount ?? 1) > 1 && (
            <label className="qw__row qw__row--sep" title="Extiende el overlay por todos los monitores (la página se recarga)">
              <input type="checkbox" checked={!!st.overlayAllDisplays} onChange={(e) => set({ overlayAllDisplays: e.target.checked })} />
              <span>Triple pantalla (todos los monitores)</span>
            </label>
          )}
          <button className="qw__lock" type="button" onClick={() => set({ widgetsLocked: !locked })}>
            {locked ? "Desbloquear para mover" : "Bloquear (clics atraviesan)"}
          </button>
        </div>
      )}
    </div>
  );
};
