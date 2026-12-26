import { useEffect, useState } from "react";
import { useOverlayState } from "../contexts/useOverlayState";

/** Estado visible del ingeniero: activado, botones asignados y si se está manteniendo el botón de hablar. */
export function useEngineerStatus() {
  const o = useOverlayState() as { engineerEnabled?: boolean; engineerVoice?: boolean };
  const [bindings, setBindings] = useState(0);
  const [listening, setListening] = useState(false);
  useEffect(() => {
    const api = window.ifuelOverlay;
    if (!api) return;
    const apply = (c: { pttBindings?: unknown[] } | null | undefined) => setBindings(Array.isArray(c?.pttBindings) ? c.pttBindings.length : 0);
    void api.getEngineerConfig?.().then(apply).catch(() => {});
    const offCfg = api.onEngineerConfig?.(apply);
    const offPtt = api.onEngineerPtt?.((p) => setListening(p.state === "down"));
    return () => { offCfg?.(); offPtt?.(); };
  }, []);
  return { enabled: !!o.engineerEnabled, voice: !!o.engineerEnabled && !!o.engineerVoice, bindings, listening: !!o.engineerEnabled && listening };
}
