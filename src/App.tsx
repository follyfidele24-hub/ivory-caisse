import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { FRESH_KEY, StoreProvider, useStore, type TxnType } from "./lib/store";
import { fmtF } from "./lib/format";
import { setCurrency } from "./lib/currency";
import { applyTheme } from "./lib/themes";
import { NATIVE_SECURE_RESUME } from "./lib/native";
import { Capacitor } from "@capacitor/core";
import { Lock } from "lucide-react";
import { clearPending, getPending, recheckLicense, verifyPayment } from "./lib/payments";
import { longDate } from "./lib/format";
import Dashboard from "./components/Dashboard";
import AddTxn from "./components/AddTxn";
import { ping } from "./lib/stats";
import StaffHome from "./components/StaffHome";
import SyncBadge from "./components/SyncBadge";
import { inviteFromUrl } from "./lib/sync/invite";

/* Écrans chargés à la demande : l'app démarre plus vite en 3G */
const Landing = lazy(() => import("./components/Landing"));
const Onboarding = lazy(() => import("./components/Onboarding"));
const Stock = lazy(() => import("./components/Stock"));
const Debts = lazy(() => import("./components/Debts"));
const Reports = lazy(() => import("./components/Reports"));
const Settings = lazy(() => import("./components/Settings"));
const Premium = lazy(() => import("./components/Premium"));
const JoinShop = lazy(() => import("./components/JoinShop"));

function ScreenLoader() {
  return (
    <div className="flex min-h-[60dvh] items-center justify-center" role="status" aria-label="Chargement">
      <span className="h-8 w-8 animate-spin rounded-full border-2 border-fg/10 border-t-brand" />
    </div>
  );
}

/* Précharge les onglets en arrière-plan une fois l'app affichée */
const prefetchTabs = () => {
  void import("./components/Stock");
  void import("./components/Debts");
  void import("./components/Reports");
  void import("./components/Settings");
};
import LockScreen from "./components/LockScreen";
import BottomNav, { type Tab } from "./components/BottomNav";
import { Toast } from "./components/ui";

function AppShell() {
  const { profile, deleteTxn, updateProfile, setPlan, isStaff, paidPlan, trial, suspended, shopLink, leaveShop, lockPin, syncStatus } = useStore();

  /* Statistiques anonymes (coupables dans Réglages) */
  useEffect(() => {
    if (!profile || profile.statsOff) return;
    ping(paidPlan, trial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.statsOff, paidPlan, trial.active, trial.ended]);
  const [premiumStep, setPremiumStep] = useState<"plans" | "success">("plans");
  const toastTimer = useRef<number | undefined>(undefined);
  const [tab, setTab] = useState<Tab>("home");
  const [addOpen, setAddOpen] = useState(false);
  const [premiumOpen, setPremiumOpen] = useState(false);
  const [locked, setLocked] = useState(() => {
    try {
      if (sessionStorage.getItem(FRESH_KEY)) {
        sessionStorage.removeItem(FRESH_KEY);
        return false;
      }
    } catch {
      /* rien */
    }
    return lockPin;
  });
  const [toast, setToast] = useState<{ msg: string; kind: "sale" | "expense" | "info"; undoId?: string } | null>(null);

  const showToast = (t: NonNullable<typeof toast>, ms: number) => {
    window.clearTimeout(toastTimer.current);
    setToast(t);
    toastTimer.current = window.setTimeout(() => setToast(null), ms);
  };

  useEffect(() => {
    const id = window.setTimeout(prefetchTabs, 1500);
    return () => window.clearTimeout(id);
  }, []);

  /* ---------- Abonnement : expiration ---------- */
  useEffect(() => {
    if (!profile || profile.plan === "free" || profile.plan === "life") return;
    if (typeof profile.premiumUntil === "number" && profile.premiumUntil < Date.now()) {
      setPlan("free");
      /* Un ancien abonné ne reçoit pas l'essai offert aux nouvelles boutiques */
      updateProfile({ premiumUntil: undefined, trialStart: profile.trialStart ?? 1, trialEndSeen: true });
      showToast({ msg: "Ton abonnement a expiré — renouvelle-le quand tu veux", kind: "info" }, 4000);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.plan, profile?.premiumUntil]);

  /* ---------- Licence Chariow : revérifiée une fois par jour (annulation, remboursement) ---------- */
  useEffect(() => {
    const key = profile?.licenseKey;
    if (!key || !navigator.onLine) return;
    if (Date.now() - (profile?.licenseCheckedAt ?? 0) < 24 * 3600 * 1000) return;
    let alive = true;
    recheckLicense(key).then((r) => {
      if (!alive) return;
      if (r.ok) {
        updateProfile({ plan: r.plan, premiumUntil: r.until, licenseCheckedAt: Date.now() });
      } else if (!r.network && r.code !== "disabled") {
        /* Licence annulée, expirée ou retirée de ce téléphone */
        setPlan("free");
        updateProfile({ licenseKey: undefined, premiumUntil: undefined, licenseCheckedAt: Date.now(), trialStart: profile?.trialStart ?? 1, trialEndSeen: true });
        showToast({ msg: r.error, kind: "info" }, 4500);
      }
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.licenseKey]);

  /* ---------- Retour de paiement Chariow (ou paiement resté en attente) ---------- */
  useEffect(() => {
    const url = new URL(window.location.href);
    const fromUrl = url.searchParams.get("paiement") === "retour" ? url.searchParams.get("tx") : null;
    const pending = getPending();
    const tx = fromUrl ?? pending?.tx;
    if (fromUrl || url.searchParams.has("paiement")) {
      url.searchParams.delete("paiement");
      url.searchParams.delete("tx");
      window.history.replaceState(null, "", url.pathname + (url.search === "?" ? "" : url.search) + url.hash);
    }
    if (!tx) return;
    if (fromUrl) showToast({ msg: "Vérification de ton paiement…", kind: "info" }, 6000);
    let alive = true;
    (async () => {
      /* La licence peut mettre quelques secondes à être générée : 6 essais espacés */
      for (let i = 0; i < 6 && alive; i++) {
        const r = await verifyPayment(tx);
        if (!alive) return;
        if (r.status === "paid") {
          clearPending();
          /* La clé de licence est gardée : elle sert aux revérifications (remboursement, expiration) */
          updateProfile({
            plan: r.plan,
            premiumUntil: r.until,
            lastPaymentTx: tx,
            ...(r.key ? { licenseKey: r.key.toUpperCase().replace(/\s+/g, ""), licenseCheckedAt: Date.now() } : {}),
          });
          setPremiumStep("success");
          setPremiumOpen(true);
          showToast(
            { msg: r.until ? `Premium actif jusqu'au ${longDate(r.until)}` : "Premium à vie activé", kind: "sale" },
            4000
          );
          return;
        }
        if (r.status === "refused") {
          clearPending();
          if (fromUrl) showToast({ msg: "Paiement non abouti — aucun montant n'a été validé", kind: "expense" }, 4500);
          return;
        }
        if (r.status === "error") {
          if (fromUrl) showToast({ msg: r.message, kind: "info" }, 4500);
          return;
        }
        await new Promise((res) => window.setTimeout(res, 3000));
      }
      if (alive && fromUrl)
        showToast({ msg: "Paiement en attente de confirmation — on revérifie à la prochaine ouverture", kind: "info" }, 5000);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Un vendeur ne voit ni les rapports ni les réglages */
  useEffect(() => {
    if (isStaff && (tab === "reports" || tab === "settings")) setTab("home");
  }, [isStaff, tab]);

  /* Verrouillage automatique : 5 min sans geste pour le patron, 30 min pour un vendeur */
  useEffect(() => {
    if (!lockPin || locked) return;
    const limit = (isStaff ? 30 : 5) * 60_000;
    let last = Date.now();
    const touch = () => {
      last = Date.now();
    };
    const evs = ["pointerdown", "keydown"] as const;
    evs.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const id = window.setInterval(() => {
      if (Date.now() - last > limit) setLocked(true);
    }, 15_000);
    return () => {
      evs.forEach((e) => window.removeEventListener(e, touch));
      window.clearInterval(id);
    };
  }, [lockPin, locked, isStaff]);

  useEffect(() => {
    const secureResume = () => {
      if (lockPin) setLocked(true);
    };
    window.addEventListener(NATIVE_SECURE_RESUME, secureResume);
    return () => window.removeEventListener(NATIVE_SECURE_RESUME, secureResume);
  }, [lockPin]);

  const onSaved = (kind: TxnType, amount: number, id: string) => {
    showToast(
      {
        msg: kind === "sale" ? `Vente encaissée · +${fmtF(amount)}` : `Dépense notée · ${fmtF(amount)}`,
        kind: kind === "sale" ? "sale" : "expense",
        undoId: id,
      },
      5000
    );
  };

  const undo = () => {
    if (!toast?.undoId) return;
    const ok = deleteTxn(toast.undoId);
    if (navigator.vibrate) navigator.vibrate(8);
    showToast({ msg: ok ? "Saisie annulée" : "Annulation refusée : demande au patron", kind: "info" }, 2400);
  };

  if (suspended) {
    return (
      <div className="noise relative flex min-h-dvh flex-col items-center justify-center bg-ink px-8 text-center" data-testid="suspended">
        <span className="mb-5 flex h-16 w-16 items-center justify-center rounded-3xl border border-rose/30 bg-rose/10 text-rose">
          <Lock size={26} aria-hidden="true" />
        </span>
        <h1 className="font-display text-2xl font-extrabold tracking-tight">Accès suspendu par le patron</h1>
        <p className="mt-2 max-w-xs text-sm text-muted">
          {shopLink?.shopName ?? "La boutique"} a coupé l'accès de ce téléphone.{" "}
          {syncStatus.pending
            ? `${syncStatus.pending} envoi(s) en attente : ils partiront si le patron réactive ton accès.`
            : "Tes ventes déjà envoyées sont gardées dans la boutique."}
        </p>
        <button
          onClick={() =>
            window.confirm(
              syncStatus.pending
                ? `Quitter la boutique ? ${syncStatus.pending} envoi(s) pas encore reçus par le patron seront perdus.`
                : "Quitter la boutique sur ce téléphone ?",
            ) && leaveShop()
          }
          className="tap mt-8 text-xs font-bold text-muted underline underline-offset-4"
        >
          Quitter la boutique sur ce téléphone
        </button>
      </div>
    );
  }

  return (
    <div className="noise relative min-h-dvh bg-ink">
      <div className="pointer-events-none fixed -left-24 top-[-6rem] h-72 w-72 rounded-full bg-brand/12 blur-[100px]" />
      <div className="pointer-events-none fixed -right-28 top-1/3 h-72 w-72 rounded-full bg-mint/8 blur-[110px]" />

      <main className="relative mx-auto max-w-md px-5 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <SyncBadge />
        <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
          >
            <Suspense fallback={<ScreenLoader />}>
            {tab === "home" &&
              (isStaff ? (
                <StaffHome onLock={() => setLocked(true)} />
              ) : (
                <Dashboard onPremium={() => setPremiumOpen(true)} onSettings={() => setTab("settings")} onStock={() => setTab("stock")} />
              ))}
            {tab === "stock" && <Stock />}
            {tab === "debts" && <Debts onPremium={() => setPremiumOpen(true)} />}
            {tab === "reports" && !isStaff && <Reports onPremium={() => setPremiumOpen(true)} />}
            {tab === "settings" && !isStaff && <Settings onPremium={() => setPremiumOpen(true)} onBack={() => setTab("home")} />}
            </Suspense>
          </motion.div>
        </AnimatePresence>
      </main>

      <BottomNav tab={tab} onTab={setTab} onAdd={() => setAddOpen(true)} staffMode={isStaff} onLock={() => setLocked(true)} />

      <AddTxn open={addOpen} onClose={() => setAddOpen(false)} onSaved={onSaved} />

      <Suspense fallback={null}>
        <AnimatePresence>
          {premiumOpen && !isStaff && (
            <Premium
              initialStep={premiumStep}
              onClose={() => {
                setPremiumOpen(false);
                setPremiumStep("plans");
              }}
            />
          )}
        </AnimatePresence>
      </Suspense>

      {locked && lockPin && <LockScreen onUnlock={() => setLocked(false)} />}

      <Toast
        message={toast?.msg ?? null}
        kind={toast?.kind ?? "info"}
        action={toast?.undoId ? { label: "Annuler", onClick: undo } : undefined}
      />
    </div>
  );
}

function Root() {
  const { launched, profile, markLaunched } = useStore();
  /* Lien d'invitation scanné par un vendeur : ?rejoindre=CODE */
  const [joinCode, setJoinCode] = useState<string | null>(() => {
    const c = inviteFromUrl(window.location.href);
    if (c) {
      const url = new URL(window.location.href);
      url.searchParams.delete("rejoindre");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
    return c;
  });

  /* Applique la devise et le thème choisis par l'utilisateur */
  useEffect(() => {
    setCurrency(profile?.currency);
  }, [profile?.currency]);

  /* Mode clair par défaut, y compris sur la page d'accueil ; le sombre reste au choix dans Réglages */
  const mode = profile?.mode ?? "light";
  useEffect(() => {
    applyTheme(profile?.theme, mode);
    if (mode !== "auto") return;
    const mq = window.matchMedia?.("(prefers-color-scheme: light)");
    const on = () => applyTheme(profile?.theme, mode);
    mq?.addEventListener?.("change", on);
    return () => mq?.removeEventListener?.("change", on);
  }, [profile?.theme, mode]);

  return (
    <Suspense fallback={<ScreenLoader />}>
    <AnimatePresence mode="wait">
      {!profile && joinCode !== null ? (
        <motion.div key="join" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: 0.98 }}>
          <JoinShop initialCode={joinCode} onCancel={() => setJoinCode(null)} />
        </motion.div>
      ) : !launched && !Capacitor.isNativePlatform() ? (
        <motion.div key="landing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: 0.98 }}>
          <Landing onStart={markLaunched} />
        </motion.div>
      ) : !profile ? (
        <motion.div key="onboarding" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: 0.98 }}>
          <Onboarding onJoin={() => setJoinCode("")} />
        </motion.div>
      ) : (
        <motion.div key="app" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <AppShell />
        </motion.div>
      )}
    </AnimatePresence>
    </Suspense>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <StoreProvider>
        <Root />
      </StoreProvider>
    </MotionConfig>
  );
}
