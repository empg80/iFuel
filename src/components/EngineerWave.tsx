import React from "react";
import { useOverlayState } from "../contexts/useOverlayState";
import { useEngineerStatus } from "../engineer/useEngineerStatus";
import { useEngineerSpeaking } from "../engineer/speakingStatus";
import { FloatingWidget } from "./FloatingWidget";

const BARS = 17;

/** Onda de audio simulada: verde mientras habla el ingeniero, roja mientras escuchas (botón de hablar pulsado), tenue en reposo. */
export const EngineerWavePill: React.FC<{ speaking: boolean; listening: boolean }> = ({ speaking, listening }) => {
  const state = listening ? "listen" : speaking ? "speak" : "idle";
  return (
    <div className="eng-wave" data-s={state} role="img" aria-label={state === "speak" ? "El ingeniero está hablando" : state === "listen" ? "Escuchando" : "Ingeniero en silencio"}>
      {Array.from({ length: BARS }, (_, i) => (
        // cada barra con retardo y duración distintos para que parezca voz y no un patrón fijo
        <i key={i} style={{ animationDelay: `${((i * 37) % 11) * -90}ms`, animationDuration: `${520 + ((i * 53) % 7) * 70}ms` }} />
      ))}
    </div>
  );
};

export const EngineerWave: React.FC = () => {
  const o = useOverlayState() as { engineerEnabled?: boolean; engineerWaveVisible?: boolean; engineerWaveScale?: number };
  const { listening } = useEngineerStatus();
  const speaking = useEngineerSpeaking();
  return (
    <FloatingWidget id="engineerWave" visible={!!o.engineerEnabled && (o.engineerWaveVisible ?? true)} scale={o.engineerWaveScale ?? 1} defaultPos={{ x: 20, y: 180 }}>
      <EngineerWavePill speaking={speaking} listening={listening} />
    </FloatingWidget>
  );
};
