/** Ventana de reincorporación (solo existe cuando el coche está fuera de pista). */
export type Rejoin = {
  state: "bad" | "wait" | "go";
  carNum: string | number | null; // rival que más condiciona
  etaSec: number | null; // llegada del rival más cercano
  waitSec: number | null; // segundos hasta el primer hueco seguro (null = no hay hueco en el horizonte)
  freeSec: number; // duración del hueco seguro
  danger: Array<{ from: number; to: number }>; // zonas de peligro en segundos (0 = ahora)
  linger?: boolean;
};
export const REJOIN_HORIZON_S = 12;
