import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Capacitor } from "@capacitor/core";
import "@fontsource-variable/inter";
import "@fontsource-variable/bricolage-grotesque";
import "./index.css";
import App from "./App";
import { setupNativeRuntime } from "./lib/native";
import { isMoveTarget, isOldHost } from "./lib/move";
import { MoveScreen, OldHostBanner } from "./components/Move";

/* Déménagement Netlify → Cloudflare : la nouvelle adresse reçoit les données avant de lancer la caisse */
const moving = isMoveTarget(window.location.href, window.opener);
const oldHost = isOldHost(window.location.hostname) && !Capacitor.isNativePlatform();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {moving ? (
      <MoveScreen />
    ) : (
      <>
        {oldHost && <OldHostBanner />}
        <App />
      </>
    )}
  </StrictMode>
);

void setupNativeRuntime();

// Mode hors-ligne complet (PWA) — uniquement en production
if (!Capacitor.isNativePlatform() && "serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      /* hors-ligne indisponible, l'app reste fonctionnelle */
    });
  });
}
