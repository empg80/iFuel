// Comandos de boxes hacia iRacing (mensajes de difusión del SDK). Solo desde la app (IPC), nunca desde el WebSocket:
// el WS también lo usan las páginas OBS y no debe poder cambiar la parada.

// irsdk_PitCommandMode
export const PIT = { Clear: 0, WS: 1, Fuel: 2, LF: 3, RF: 4, LR: 5, RR: 6, ClearTires: 7, FR: 8, ClearWS: 9, ClearFR: 10, ClearFuel: 11 };

// irsdk_PitSvFlags
export const PIT_FLAGS = { LF: 0x01, RF: 0x02, LR: 0x04, RR: 0x08, Fuel: 0x10, Windshield: 0x20, FastRepair: 0x40 };
export const PIT_TYRE_MASK = PIT_FLAGS.LF | PIT_FLAGS.RF | PIT_FLAGS.LR | PIT_FLAGS.RR;

export const MAX_PIT_FUEL_LITERS = 400; // tope de cordura (el depósito real lo limita iRacing)

/**
 * @param {{triggerPitChange?:Function, triggerPitClearCommand?:Function, triggerPitCommand?:Function}|null} sdk
 * @param {{kind:"fuel", liters:number}|{kind:"tyres", on:boolean}|{kind:"windshield", on:boolean}|{kind:"fastRepair", on:boolean}|{kind:"tyreSet", tyres:string[]}|{kind:"clear"}} cmd
 * @returns {{ok:boolean, reason?:string}}
 */
export function sendPitCommand(sdk, cmd) {
  if (!sdk) return { ok: false, reason: "sin-sdk" };
  if (!cmd || typeof cmd !== "object") return { ok: false, reason: "orden-invalida" };
  try {
    switch (cmd.kind) {
      case "fuel": {
        const l = cmd.liters;
        if (typeof l !== "number" || !Number.isFinite(l) || l < 0 || l > MAX_PIT_FUEL_LITERS) return { ok: false, reason: "litros-invalidos" };
        // Fuel con 0 significa "usar la cantidad existente", así que para no repostar se desmarca
        if (l === 0) sdk.triggerPitClearCommand(PIT.ClearFuel);
        else sdk.triggerPitChange(PIT.Fuel, Math.round(l));
        return { ok: true };
      }
      case "tyres": {
        if (typeof cmd.on !== "boolean") return { ok: false, reason: "orden-invalida" };
        if (cmd.on) for (const t of [PIT.LF, PIT.RF, PIT.LR, PIT.RR]) sdk.triggerPitChange(t, 0); // 0 = presión actual
        else sdk.triggerPitClearCommand(PIT.ClearTires);
        return { ok: true };
      }
      case "tyreSet": {
        const map = { LF: PIT.LF, RF: PIT.RF, LR: PIT.LR, RR: PIT.RR };
        if (!Array.isArray(cmd.tyres) || cmd.tyres.length === 0 || !cmd.tyres.every((t) => t in map)) return { ok: false, reason: "orden-invalida" };
        sdk.triggerPitClearCommand(PIT.ClearTires); // solo esas ruedas: se borra lo anterior y se marcan las pedidas
        for (const t of new Set(cmd.tyres)) sdk.triggerPitChange(map[t], 0);
        return { ok: true };
      }
      case "fastRepair": {
        if (typeof cmd.on !== "boolean") return { ok: false, reason: "orden-invalida" };
        if (cmd.on) sdk.triggerPitCommand(PIT.FR);
        else sdk.triggerPitClearCommand(PIT.ClearFR);
        return { ok: true };
      }
      case "windshield": {
        if (typeof cmd.on !== "boolean") return { ok: false, reason: "orden-invalida" };
        if (cmd.on) sdk.triggerPitCommand(PIT.WS);
        else sdk.triggerPitClearCommand(PIT.ClearWS);
        return { ok: true };
      }
      case "clear":
        sdk.triggerPitClearCommand(PIT.Clear);
        return { ok: true };
      default:
        return { ok: false, reason: "orden-desconocida" };
    }
  } catch (err) {
    return { ok: false, reason: `error: ${err?.message ?? err}` };
  }
}

/** Servicio de boxes programado, a partir de PitSvFuel (litros a repostar) y PitSvFlags. */
export function pitServiceFrom(fuelAdd, flags) {
  const f = Number.isFinite(flags) ? flags : 0;
  const fuel = Number.isFinite(fuelAdd) && fuelAdd > 0 ? Math.round(fuelAdd * 10) / 10 : 0;
  return {
    fuelAdd: f & PIT_FLAGS.Fuel ? fuel : 0,
    tyres: (f & PIT_TYRE_MASK) === PIT_TYRE_MASK ? "all" : (f & PIT_TYRE_MASK) === 0 ? "none" : "some",
    windshield: !!(f & PIT_FLAGS.Windshield),
    fastRepair: !!(f & PIT_FLAGS.FastRepair),
  };
}
