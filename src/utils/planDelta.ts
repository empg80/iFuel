/** Comparación del consumo real (última vuelta) contra el consumo del plan, y su efecto en la autonomía. */
export type PlanDelta = {
  /** L/v reales − L/v del plan (positivo = gastas más de lo previsto) */
  burnDelta: number;
  /** vueltas de autonomía con el consumo real − con el del plan (negativo = te quedas corto) */
  lapsDelta: number;
  /** vuelta de carrera hasta la que llega el depósito con el consumo del plan / con el real */
  reachPlan: number;
  reachReal: number;
  tone: "good" | "warn" | "bad";
};

export function planDelta(lap: number, fuel: number | null, planBurn: number | null, realBurn: number | null): PlanDelta | null {
  const ok = (v: number | null): v is number => v != null && Number.isFinite(v) && v > 0;
  if (!ok(fuel) || !ok(planBurn) || !ok(realBurn) || lap <= 0) return null;
  const lapsPlan = fuel / planBurn;
  const lapsReal = fuel / realBurn;
  const lapsDelta = lapsReal - lapsPlan;
  const tone = lapsDelta >= -0.1 ? "good" : lapsDelta >= -0.75 ? "warn" : "bad";
  return { burnDelta: realBurn - planBurn, lapsDelta, reachPlan: lap + lapsPlan, reachReal: lap + lapsReal, tone };
}
