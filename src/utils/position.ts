import { saveJsonToStorage } from "./storage";

export type WidgetPosition = { x: number; y: number };

// Versión del sistema de posiciones. Hasta la beta.4 los widgets se colocaban con position: relative
// dentro de un contenedor centrado, así que lo guardado eran desplazamientos respecto al centro
// (a menudo negativos y enormes). Desde la beta.5 son coordenadas de la ventana: lo antiguo
// dejaba los widgets fuera de pantalla, por eso se descarta una sola vez.
const LAYOUT_VERSION_KEY = "ifuel-pos-version";
const LAYOUT_VERSION = "2";
const POS_PREFIX = "ifuel-pos-";

function migratePositionsOnce() {
  try {
    if (localStorage.getItem(LAYOUT_VERSION_KEY) === LAYOUT_VERSION) return;
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(POS_PREFIX) && key !== LAYOUT_VERSION_KEY) localStorage.removeItem(key);
    }
    localStorage.setItem(LAYOUT_VERSION_KEY, LAYOUT_VERSION);
  } catch {
    // sin almacenamiento: se usan las posiciones por defecto
  }
}
migratePositionsOnce();

const MIN_VISIBLE_X = 80; // al menos esta parte del widget debe quedar dentro de la ventana
const MIN_VISIBLE_Y = 40;

export type ScreenRect = { x: number; y: number; width: number; height: number; primary?: boolean };

/** Monitores reales dentro de la ventana del overlay (los da el proceso principal); vacío = toda la ventana. */
function getScreens(): ScreenRect[] {
  try {
    const list = (window as unknown as { ifuelOverlay?: { getScreens?: () => ScreenRect[] } }).ifuelOverlay?.getScreens?.();
    if (Array.isArray(list) && list.length) return list;
  } catch { /* sin puente: ventana completa */ }
  return [];
}

function clampInto(pos: WidgetPosition, r: ScreenRect): WidgetPosition {
  return {
    x: Math.min(Math.max(r.x, pos.x), r.x + Math.max(0, r.width - MIN_VISIBLE_X)),
    y: Math.min(Math.max(r.y, pos.y), r.y + Math.max(0, r.height - MIN_VISIBLE_Y)),
  };
}

const dist2 = (a: WidgetPosition, b: WidgetPosition) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/**
 * Mantiene el widget dentro de un monitor real. Con varios monitores de distinta altura/posición la ventana
 * contiene zonas muertas: si la posición cae en una, pasa al monitor más cercano. Sin información de monitores
 * (o con un solo monitor) se recorta contra la ventana, como siempre.
 */
export function clampPosition(
  pos: WidgetPosition,
  viewport: { width: number; height: number } = { width: window.innerWidth, height: window.innerHeight },
  screens: ScreenRect[] = getScreens(),
): WidgetPosition {
  if (screens.length === 0) return clampInto(pos, { x: 0, y: 0, ...viewport });
  let best = clampInto(pos, screens[0]);
  for (const r of screens) {
    const c = clampInto(pos, r);
    if (c.x === pos.x && c.y === pos.y) return c; // ya está dentro de este monitor
    if (dist2(c, pos) < dist2(best, pos)) best = c;
  }
  return best;
}

/** Monitor elegido por el usuario dentro de la ventana del overlay (null = sin información: usar la ventana entera). */
export function primaryScreen(): ScreenRect | null {
  const screens = getScreens();
  return screens.find((r) => r.primary) ?? screens[0] ?? null;
}

/** Posición para widgets sin posición válida (primera vez, tras restablecer o monitor desconectado): dentro del monitor elegido. */
function placeInPrimary(pos: WidgetPosition, screens: ScreenRect[]): WidgetPosition | null {
  if (screens.length === 0) return null;
  const inside = screens.some((r) => { const c = clampInto(pos, r); return c.x === pos.x && c.y === pos.y; });
  if (inside) return null;
  return clampInto(pos, screens.find((r) => r.primary) ?? screens[0]);
}

// Posiciones que se mostraron recortadas porque la ventana era más pequeña que la guardada (p. ej. ventana
// normal de pitboard/replay frente al overlay a pantalla completa). No se vuelven a guardar tal cual:
// lo guardado solo cambia cuando el usuario arrastra el widget.
const clampedOnLoad = new Map<string, WidgetPosition>();

export function loadWidgetPosition(key: string, fallback: WidgetPosition): WidgetPosition {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return placeInPrimary(fallback, getScreens()) ?? clampPosition(fallback);
    const parsed = JSON.parse(raw) as WidgetPosition;
    if (typeof parsed.x === "number" && typeof parsed.y === "number" && Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
      const shown = placeInPrimary(parsed, getScreens()) ?? clampPosition(parsed);
      if (shown.x !== parsed.x || shown.y !== parsed.y) clampedOnLoad.set(key, shown);
      else clampedOnLoad.delete(key);
      return shown;
    }
    return clampPosition(fallback);
  } catch {
    return clampPosition(fallback);
  }
}

/** Guarda la posición de un widget salvo que sea la versión recortada que solo se mostró al cargar. */
export function persistPosition(key: string, pos: WidgetPosition): void {
  const shown = clampedOnLoad.get(key);
  if (shown && shown.x === pos.x && shown.y === pos.y) return;
  clampedOnLoad.delete(key);
  saveJsonToStorage(key, pos);
}
