// vite.config.ts
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { visualizer } from "rollup-plugin-visualizer";

// Content-Security-Policy solo para el build empaquetado (en dev Vite necesita scripts inline
// para el hot reload). La UI solo habla con el servidor WS local de iFuel.
// La app no ejecuta eval ni WebAssembly: Vosk (voz del ingeniero) vive aislado en voice-host.html, que tiene su propia CSP.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "worker-src 'none'",
  "style-src 'self' 'unsafe-inline'", // React usa atributos style
  "img-src 'self' data:",
  "font-src 'self' data:",
  "media-src 'self'",
  "frame-src 'self'", // voice-host.html
  "connect-src ws://127.0.0.1:7071 blob:", // blob: = lee el modelo de voz que ella misma creó para pasarlo al host
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

// Página aislada de la voz: sin red, solo su script, y con lo que Vosk necesita (worker en blob, WebAssembly y eval de Emscripten).
const HOST_CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval' blob:",
  "worker-src blob:", // vosk-browser crea su worker desde un blob; sin esto el modelo se queda cargando para siempre
  "connect-src blob: data:", // el worker lee el modelo desde un blob local y el WASM viene incrustado como data:
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

function cspForBuild(): Plugin {
  return {
    name: "ifuel-csp",
    apply: "build",
    transformIndexHtml(html, ctx) {
      const csp = /voice-host\.html$/.test(ctx.filename ?? ctx.path ?? "") ? HOST_CSP : CSP;
      // Tras <meta charset>, que debe ir lo primero del <head>
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`,
      );
    },
  };
}

export default defineConfig({
  // Rutas relativas: Electron carga dist/index.html con loadFile (file://), donde
  // "/assets/..." (base por defecto) no resuelve y la ventana quedaba en blanco.
  base: "./",
  plugins: [
    react(),
    cspForBuild(),
    // El informe de tamaño solo se genera a demanda: ANALYZE=1 npm run build
    ...(process.env.ANALYZE
      ? [
          visualizer({
            filename: "stats.html",
            open: false,
            gzipSize: true,
            brotliSize: true,
          }),
        ]
      : []),
  ],
  build: {
    sourcemap: false,
    rollupOptions: {
      input: { main: "index.html", "voice-host": "voice-host.html" },
      output: {
        manualChunks: {
          react: ["react", "react-dom"],
        },
      },
    },
  },
});
