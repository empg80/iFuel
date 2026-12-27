// global.d.ts
export {};

type VoiceStatus = { state: "idle" | "downloading" | "preparing" | "ready" | "error"; pct?: number; message?: string };

declare global {
  interface IfuelOverlayState {
    fuelVisible?: boolean;
    standingBattleVisible?: boolean;
    yellowVisible?: boolean;
    pitClearAirVisible?: boolean;
    rejoinVisible?: boolean;
    engineerEnabled?: boolean;
    engineerVoice?: boolean;
    engineerAlerts?: string[];
    rejoinScale?: number;
    engineerBadgeVisible?: boolean;
    engineerWaveVisible?: boolean;
    engineerBadgeScale?: number;
    engineerWaveScale?: number;
    standingsVisible?: boolean;
    standingsIrDelta?: boolean;
    driverVisible?: boolean;
    weatherVisible?: boolean;
    carVisible?: boolean;
    dashVisible?: boolean;
    showAllWidgets?: boolean;
    hideOutOfCar?: boolean;
    overlayAllDisplays?: boolean;
    displayCount?: number;
    quickPanelVisible?: boolean;
    widgetsLocked?: boolean;
    /** La ventana principal es ahora mismo un overlay transparente sobre el juego (lo calcula main). */
    overlayActive?: boolean;
    fuelSettingsVisible?: boolean;
    /** Nivel de detalle del widget de combustible en el overlay. */
    fuelDetail?: "compact" | "full";

    spotterEnabled?: boolean;
    spotterTones?: boolean;
    spotterVoice?: boolean;
    spotterAlerts?: boolean;
    spotterVolume?: number;
    spotterMuted?: string[];
    spotterVoiceName?: string;
    spotterTestNonce?: number;

    fuelScale?: number;
    relativeScale?: number;
    pitClearScale?: number;
    yellowScale?: number;
    standingsScale?: number;
    driverScale?: number;
    weatherScale?: number;
    carScale?: number;
    dashScale?: number;

    layoutMode?: "free" | "pitboard" | "replay"; // añade "replay"
    replayVisible?: boolean; // opcional, para saber si la ventana está abierta
    replayDesign?: "tv" | "ribbon" | "pylon";
    replayPalette?: "cyan" | "f1" | "green" | "orange" | "mono" | "custom";
    replayGapMode?: "leader" | "interval";
    replayGuides?: boolean;
    replayPhaseS?: number;
    replayCustom?: { fondo: string; acento: string; acento2: string };
  }

  interface IfuelOverlayAPI {
    onOverlayStateChanged(
      callback: (state: IfuelOverlayState) => void,
    ): () => void;
    setMouseCapture?(capture: boolean): void;
    getState?(): Promise<IfuelOverlayState>;
    getScreens?(): { x: number; y: number; width: number; height: number; primary?: boolean }[];
    updateState?(partial: Partial<IfuelOverlayState>): Promise<unknown>;
    getEngineerConfig?(): Promise<{ phrases: Record<string, string>; fuelStep: number; fuelBigStep: number; pttBindings?: { guid: string; name: string; button: number }[]; micName?: string; voicePhrases?: Record<string, string[]> }>;
    pitCommand?(cmd: unknown): Promise<{ ok: boolean; reason?: string }>;
    onEngineerCommand?(callback: (id: string) => void): () => void;
    historyList?(): Promise<Record<string, unknown>>;
    reportEngineer?(p: { diag?: string; voice?: { phase: string; pct?: number; message?: string }; heard?: { text: string; command: string | null }; mics?: { active: string; list: string[] }; micLevel?: number }): Promise<void>;
    voiceEnsureModel?(): Promise<Uint8Array>;
    getVoiceStatus?(): Promise<VoiceStatus>;
    onVoiceStatus?(callback: (s: VoiceStatus) => void): () => void;
    onEngineerPtt?(callback: (p: { state: "down" | "up" }) => void): () => void;
    onEngineerConfig?(callback: (cfg: { phrases: Record<string, string>; fuelStep: number; fuelBigStep: number; pttBindings?: { guid: string; name: string; button: number }[]; micName?: string; voicePhrases?: Record<string, string[]> }) => void): () => void;
    getSpotterPhrases?(): Promise<unknown>;
    onSpotterPhrases?(callback: (phrases: unknown) => void): () => void;
    ibtList?(): Promise<{ dir: string; exists: boolean; files: { path: string; name: string; size: number; mtimeMs: number }[] }>;
    ibtPick?(): Promise<{ path: string; name: string } | null>;
    ibtAnalyze?(path: string, otherPath?: string | null): Promise<{ ok: boolean; result?: unknown; error?: string }>;
    ibtPickMany?(): Promise<{ path: string; name: string }[]>;
    ibtProfile?(path: string): Promise<{ ok: boolean; result?: { name: string | null; car: string | null; track: string | null; iRating: number | null; lapS: number; bestS: number; stdS: number | null; fuelPerLap: number | null; laps: number }; error?: string }>;
  }

  interface Window {
    ifuelOverlay: IfuelOverlayAPI;
  }
}
