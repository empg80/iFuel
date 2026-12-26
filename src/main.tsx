// src/main.tsx
import React, { Suspense, lazy } from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./App.css";
import "./styles/overlay-theme.css";
import "@fontsource/barlow-semi-condensed/latin-500.css";
import "@fontsource/barlow-semi-condensed/latin-600.css";
import "@fontsource/barlow-semi-condensed/latin-700.css";
import "./styles/pitboard.css";
import "./styles/pitboard2.css";
import "./styles/fast-traffic.css";
import "./styles/fuel-saving.css";
import "./styles/dashboard.css";
import "./styles/pit-helper.css";
import "./styles/rejoin.css";
import "./styles/engineer.css";
import "./styles/replay-theme.css";
import "@fontsource/barlow-condensed/latin-500.css";
import "@fontsource/barlow-condensed/latin-600.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "@fontsource/barlow/latin-400.css";
import "@fontsource/barlow/latin-500.css";
import "./styles/replay-broadcast.css";
import { WidgetVisibilityProvider } from "./contexts/WidgetVisibilityProvider";
import { HashRouter, Routes, Route } from "react-router-dom";
import { ReplayOverlayApp } from "./components/ReplayOverlayApp";
import { ObsWidgetPage } from "./components/ObsWidgetPage";

// Vista previa con datos simulados: solo existe en builds con VITE_PREVIEW=1 (no va en el instalador)
const PreviewPage = import.meta.env.VITE_PREVIEW
  ? lazy(() => import("./preview/PreviewPage"))
  : null;

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <WidgetVisibilityProvider>
      <HashRouter>
        <Routes>
          <Route path="/" element={<App />} />
          <Route path="/replay" element={<ReplayOverlayApp />} />
          <Route path="/obs/:widget" element={<ObsWidgetPage />} />
          {PreviewPage && (
            <Route
              path="/preview"
              element={
                <Suspense fallback={null}>
                  <PreviewPage />
                </Suspense>
              }
            />
          )}
        </Routes>
      </HashRouter>
    </WidgetVisibilityProvider>
  </React.StrictMode>,
);
