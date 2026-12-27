// Diagnóstico del worker de Vosk: sus console.log y errores no llegan a ningún log de la app, y si se cuelga no hay forma de saber en qué paso.
// Mientras se crea el modelo se envuelve `Worker` para que un arranque previo reenvíe sus mensajes a la página.

/** Código previo del worker: reenvía console.*, errores y rechazos con postMessage({__diag}) y luego carga el worker original. */
export function diagBootstrap(originalUrl: string): string {
  return `(function(){
  var send = function (s) { try { self.postMessage({ __diag: String(s).slice(0, 300) }); } catch (e) {} };
  ["log", "warn", "error"].forEach(function (k) {
    var o = console[k] ? console[k].bind(console) : function () {};
    console[k] = function () { send(k + ": " + Array.prototype.map.call(arguments, String).join(" ")); o.apply(null, arguments); };
  });
  self.addEventListener("error", function (e) { send("excepción: " + (e && e.message ? e.message : e)); });
  self.addEventListener("unhandledrejection", function (e) { send("rechazo: " + (e && e.reason && e.reason.message ? e.reason.message : e.reason)); });
  send("worker iniciado");
})();
importScripts(${JSON.stringify(originalUrl)});`;
}

/**
 * Activa el reenvío para los workers que se creen hasta llamar a la función devuelta.
 * Si algo falla al envolver, el worker se crea tal cual (el diagnóstico nunca debe impedir cargar la voz).
 */
export function captureWorkerDiag(onDiag: (line: string) => void, target: { Worker: typeof Worker } = globalThis as unknown as { Worker: typeof Worker }): () => void {
  const Real = target.Worker;
  if (typeof Real !== "function") return () => {};
  class Wrapped extends Real {
    constructor(url: string | URL, options?: WorkerOptions) {
      let finalUrl: string | URL = url;
      try { finalUrl = URL.createObjectURL(new Blob([diagBootstrap(String(url))], { type: "application/javascript" })); } catch { finalUrl = url; }
      super(finalUrl, options);
      this.addEventListener("message", (e: MessageEvent) => { const d = (e.data as { __diag?: string } | null)?.__diag; if (typeof d === "string") onDiag(d); });
      this.addEventListener("error", (e: ErrorEvent) => onDiag("error del worker: " + (e.message || "sin mensaje")));
    }
  }
  target.Worker = Wrapped as unknown as typeof Worker;
  return () => { if (target.Worker === (Wrapped as unknown as typeof Worker)) target.Worker = Real; };
}
