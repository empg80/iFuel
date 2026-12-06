import { useEffect } from "react";

const CONTROL = "button, input, select, textarea, a, [data-clickable]";

/**
 * Con los widgets bloqueados la ventana del overlay ignora el ratón (click-through) y los botones del propio
 * widget (margen de combustible +/−, etc.) no se podían pulsar. Mientras el ratón esté sobre un control se
 * captura el ratón; al salir se vuelve al click-through.
 */
export function useClickableControls() {
  useEffect(() => {
    const api = window.ifuelOverlay;
    if (!api?.setMouseCapture) return;
    let captured = false;
    let lastSent = 0;
    const set = (v: boolean) => {
      // Mientras el ratón sigue sobre un control se reenvía la captura cada ~100 ms: el proceso principal
      // vuelve a poner click-through cada vez que cambia el estado del overlay (p. ej. al marcar una casilla)
      // y, sin reafirmarla, el siguiente clic se perdía hasta salir y volver a entrar en el control.
      const now = Date.now();
      if (v === captured && !(v && now - lastSent > 100)) return;
      captured = v;
      lastSent = now;
      api.setMouseCapture?.(v);
    };
    const onMove = (e: MouseEvent) => {
      const el = e.target as Element | null;
      set(!!el?.closest?.(CONTROL));
    };
    const onDown = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.(CONTROL)) { lastSent = 0; set(true); }
    };
    const onLeave = () => set(false);
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("mousedown", onDown, true);
    document.documentElement.addEventListener("mouseleave", onLeave);
    return () => {
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("mousedown", onDown, true);
      document.documentElement.removeEventListener("mouseleave", onLeave);
      set(false);
    };
  }, []);
}
