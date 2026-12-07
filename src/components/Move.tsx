import { useEffect, useState } from "react";
import { MOVED_KEY, NEW_ORIGIN, receiveMove, sendMove, type MoveOutcome } from "../lib/move";

const NEW_LABEL = NEW_ORIGIN.replace("https://", "");

function shopLinked(): boolean {
  try {
    return Boolean(localStorage.getItem("ivorycaisse_shop"));
  } catch {
    return false;
  }
}

function alreadyMoved(): boolean {
  try {
    return Boolean(localStorage.getItem(MOVED_KEY));
  } catch {
    return false;
  }
}

/** Ancienne adresse (Netlify) : invite à passer sur la nouvelle, données comprises. */
export function OldHostBanner() {
  const [state, setState] = useState<"idle" | "busy" | MoveOutcome>(() => (alreadyMoved() ? "done" : "idle"));
  const linked = shopLinked();

  const go = async () => {
    if (state === "busy") return;
    setState("busy");
    setState(await sendMove());
  };

  const open = () => window.open(NEW_ORIGIN, "_blank");

  let text: string;
  if (state === "done") text = `C'est fait : tes données sont sur ${NEW_LABEL}. Utilise cette adresse maintenant, et installe-la sur ton écran d'accueil.`;
  else if (state === "refused") text = `La nouvelle adresse a déjà des ventes sur ce téléphone : rien n'a été écrasé. Écris-nous sur WhatsApp (+225 07 59 26 09 53), on t'aide.`;
  else if (state === "blocked") text = `Ton téléphone a bloqué l'ouverture. Autorise les fenêtres pour ce site puis réessaie.`;
  else if (state === "timeout") text = `La nouvelle adresse n'a pas répondu. Vérifie ta connexion. Si tu utilises l'app installée, ouvre plutôt ivory-caisse.netlify.app dans Chrome et réessaie.`;
  else if (linked) text = `Ivory Caisse déménage sur ${NEW_LABEL}, plus rapide. Ta boutique connectée : ouvre la nouvelle adresse et reconnecte-la.`;
  else text = `Ivory Caisse déménage sur ${NEW_LABEL} : plus rapide, et le paiement Premium y marche. Tes données suivent en un geste.`;

  return (
    <div className="sticky top-0 z-50 border-b border-brand/30 bg-brand/15 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-sm text-fg backdrop-blur" data-testid="old-host-banner">
      <p className="mx-auto max-w-md leading-snug">{text}</p>
      <div className="mx-auto mt-2 flex max-w-md gap-2">
        {state === "done" || linked ? (
          <button type="button" onClick={open} className="rounded-full bg-brand px-4 py-2 font-semibold text-white">
            Ouvrir la nouvelle adresse
          </button>
        ) : (
          <button type="button" onClick={go} disabled={state === "busy"} className="rounded-full bg-brand px-4 py-2 font-semibold text-white disabled:opacity-60" data-testid="move-go">
            {state === "busy" ? "Transfert en cours…" : state === "idle" ? "Passer à la nouvelle adresse" : "Réessayer"}
          </button>
        )}
      </div>
    </div>
  );
}

/** Nouvelle adresse ouverte par l'ancienne : reçoit les données avant de lancer la caisse. */
export function MoveScreen() {
  const [state, setState] = useState<"busy" | MoveOutcome>("busy");

  useEffect(() => {
    let alive = true;
    void receiveMove().then((r) => {
      if (!alive) return;
      setState(r);
      if (r === "done") setTimeout(() => window.location.replace(`${NEW_ORIGIN}/`), 1200);
    });
    return () => {
      alive = false;
    };
  }, []);

  const msg =
    state === "busy" ? "On récupère tes données depuis l'ancienne adresse…"
    : state === "done" ? "Tes données sont arrivées. Ouverture de ta caisse…"
    : state === "refused" ? "Ce téléphone a déjà des ventes ici : on n'a rien écrasé."
    : "Le transfert n'a pas abouti. Retourne sur l'ancienne adresse et réessaie.";

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-ink px-8 text-center text-fg" data-testid="move-screen">
      {state === "busy" && <span className="h-8 w-8 animate-spin rounded-full border-2 border-fg/10 border-t-brand" />}
      <p className="max-w-xs text-base leading-relaxed">{msg}</p>
      {state !== "busy" && state !== "done" && (
        <button type="button" onClick={() => window.location.replace(`${NEW_ORIGIN}/`)} className="rounded-full bg-brand px-5 py-2.5 font-semibold text-white">
          Ouvrir la caisse
        </button>
      )}
    </div>
  );
}
