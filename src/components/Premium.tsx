import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, Check, Crown, ExternalLink, KeyRound, Loader2, ShieldCheck, Sparkles, X } from "lucide-react";
import { PLANS, PAYMENTS, type PlanDef } from "../lib/plans";
import { renewable } from "../lib/premium";
import { activateLicense, clearPending, getPending, licensesEnabled, paymentsEnabled, rememberRefused, startPayment, verifyPayment } from "../lib/payments";
import { longDate } from "../lib/format";
import { useStore } from "../lib/store";
import { CONTACT, whatsappLink } from "../lib/contact";
import { Btn } from "./ui";
import { Capacitor } from "@capacitor/core";

type Step = "plans" | "pay" | "store" | "key" | "success";

export default function Premium({ onClose, initialStep = "plans" }: { onClose: () => void; initialStep?: Step }) {
  const { profile, setPlan, updateProfile , paidPlan } = useStore();
  const [licOn, setLicOn] = useState<boolean | null>(null);
  const [keyInput, setKeyInput] = useState("");
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const [step, setStep] = useState<Step>(initialStep);
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    paymentsEnabled().then((v) => alive && setOnline(v));
    licensesEnabled().then((v) => alive && setLicOn(v));
    return () => {
      alive = false;
    };
  }, []);
  const [chosen, setChosen] = useState<PlanDef | null>(null);
  const [processing, setProcessing] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [phone, setPhone] = useState(profile?.receipt?.phone ?? "");
  const canRenew = profile?.plan !== "free" && renewable(profile);
  const [email, setEmail] = useState("");
  const [checking, setChecking] = useState(false);
  const pending = getPending();
  const phoneOk = phone.replace(/\D/g, "").replace(/^(00)?225(?=\d{10}$)/, "").length === 10;

  const current = paidPlan;
  const storeBuild = Capacitor.isNativePlatform() && import.meta.env.VITE_STORE_BUILD === "true";

  const pick = (p: PlanDef) => {
    if (p.id === current && !canRenew) return;
    if (p.id === "free") {
      setPlan("free");
      return;
    }
    setChosen(p);
    setPayError(null);
    setStep(storeBuild ? "store" : "pay");
  };

  const pay = async () => {
    if (!chosen || processing || chosen.id === "free") return;
    setPayError(null);
    /* Pas de CinetPay : achat de la licence sur la boutique Chariow */
    if (!online && chosen.chariowUrl) {
      window.open(chosen.chariowUrl, "_blank", "noopener");
      setOpened(true);
      setKeyError(null);
      setStep("key");
      return;
    }
    /* Produit Chariow pas encore créé : la commande passe par WhatsApp */
    if (!online && !chosen.chariowUrl) {
      window.open(
        whatsappLink(`Bonjour, je veux la formule ${chosen.name} d'Ivory Caisse (${chosen.price} ${chosen.per}). Boutique : ${profile?.shop ?? ""}.`),
        "_blank",
        "noopener"
      );
      return;
    }
    if (!online) {
      setPayError(
        online === false
          ? "Le paiement en ligne n'est pas encore ouvert. Contacte Ivory Gestion sur WhatsApp pour activer Premium."
          : "Vérification du service de paiement… réessaie dans un instant."
      );
      return;
    }
    setProcessing(true);
    if (navigator.vibrate) navigator.vibrate(15);
    try {
      /* Redirige vers le guichet sécurisé CinetPay ; le retour est géré au démarrage de l'app */
      await startPayment(chosen.id, profile?.name ?? "Client", phone, email);
    } catch (e) {
      setProcessing(false);
      setPayError(e instanceof Error ? e.message : "Service de paiement indisponible. Réessaie dans un instant.");
    }
  };

  /** « J'ai payé » : vérifie tout de suite, sans attendre la réouverture de l'app */
  const checkPaid = async () => {
    if (!pending || checking) return;
    setChecking(true);
    setPayError(null);
    for (let i = 0; i < 4; i++) {
      const r = await verifyPayment(pending.tx);
      if (r.status === "paid") {
        clearPending();
        updateProfile({
          plan: r.plan,
          premiumUntil: r.until,
          lastPaymentTx: pending.tx,
          ...(r.key ? { licenseKey: r.key.toUpperCase().replace(/\s+/g, ""), licenseCheckedAt: Date.now() } : {}),
        });
        setChecking(false);
        if (navigator.vibrate) navigator.vibrate([20, 60, 30]);
        setStep("success");
        return;
      }
      if (r.status === "elsewhere") {
        setChecking(false);
        setPayError("Ce paiement a été lancé depuis un autre téléphone ou navigateur : active-le là-bas.");
        return;
      }
      if (r.status === "refused") {
        rememberRefused(pending);
        clearPending();
        setChecking(false);
        setPayError("Paiement non abouti : aucun montant n'a été prélevé. Tu peux réessayer.");
        return;
      }
      if (r.status === "error") {
        setChecking(false);
        setPayError(r.message);
        return;
      }
      await new Promise((res) => window.setTimeout(res, 3000));
    }
    setChecking(false);
    setPayError("Paiement pas encore confirmé. Si tu as validé sur ton téléphone, réessaie dans une minute ou écris-nous sur WhatsApp.");
  };

  const submitKey = async () => {
    const k = keyInput.trim();
    if (k.length < 8 || keyBusy) return;
    setKeyBusy(true);
    setKeyError(null);
    const r = await activateLicense(k);
    setKeyBusy(false);
    if (r.ok) {
      updateProfile({
        plan: r.plan,
        premiumUntil: r.until,
        licenseKey: k.toUpperCase().replace(/\s+/g, ""),
        licenseCheckedAt: Date.now(),
      });
      if (navigator.vibrate) navigator.vibrate([20, 60, 30]);
      setStep("success");
    } else {
      setKeyError(r.error);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 40 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 40 }}
      transition={{ type: "spring", stiffness: 300, damping: 32 }}
      className="fixed inset-0 z-50 overflow-y-auto bg-ink no-scrollbar"
    >
      <div className="pointer-events-none fixed -top-32 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-brand/15 blur-[110px]" />

      <div className="relative mx-auto min-h-dvh max-w-md px-5 pb-16 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <AnimatePresence mode="wait">
          {/* ------- ÉTAPE : PLANS ------- */}
          {step === "plans" && (
            <motion.div key="plans" initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }}>
              <div className="mb-6 flex items-center justify-between">
                <button onClick={onClose} className="tap btn-press flex h-10 w-10 items-center justify-center rounded-2xl border border-line bg-panel2">
                  <X size={18} />
                </button>
                <span className="flex items-center gap-1.5 rounded-full border border-brand/30 bg-brand/10 px-3.5 py-2 text-[10px] font-extrabold uppercase tracking-wider text-brand2">
                  <Crown size={12} /> Premium
                </span>
              </div>

              <h1 className="font-display text-3xl font-extrabold tracking-tight">
                Ton business
                <br />
                au niveau <span className="text-brand2">supérieur.</span>
              </h1>
              <p className="mt-2 text-sm text-muted">Paiement par Wave, Orange Money, MTN MoMo ou Moov. Annulation quand tu veux.</p>

              {/* Client « À vie » : sa formule n'est plus au catalogue, aucune carte ne correspond.
                  Sans ce message il verrait tout comme achetable et pourrait payer deux fois. */}
              {current === "life" && (
                <p className="mt-6 rounded-2xl border border-mint/30 bg-mint/10 px-4 py-3 text-sm font-bold text-mint">
                  Ton accès à vie est actif — tu n'as rien à payer.
                </p>
              )}

              <div className="mt-7 space-y-3">
                {PLANS.map((p, i) => {
                  /* La formule en cours redevient choisissable dans ses 3 derniers jours (renouvellement) */
                  const isCurrent = p.id === current && !canRenew;
                  return (
                    <motion.button
                      key={p.id}
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.07 }}
                      onClick={() => pick(p)}
                      disabled={isCurrent}
                      className={`tap card relative w-full p-5 text-left transition-all ${
                        p.highlight ? "border-brand/50 shadow-[0_0_40px_-12px_rgba(255,122,26,0.5)]" : ""
                      } ${isCurrent ? "opacity-60" : "hover:border-brand/30"}`}
                    >
                      {p.tag && (
                        <span
                          className={`absolute -top-2.5 right-4 rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider ${
                            p.highlight ? "bg-gradient-to-r from-action to-action2 text-white" : "border border-line bg-panel2 text-brand2"
                          }`}
                        >
                          {p.tag}
                        </span>
                      )}
                      <div className="flex items-baseline justify-between gap-3">
                        <div>
                          <p className="text-sm font-bold text-muted">{p.name}</p>
                          <p className="mt-0.5 font-display text-2xl font-extrabold">
                            {p.price} <span className="text-xs font-semibold text-muted">{p.per}</span>
                          </p>
                        </div>
                        {isCurrent ? (
                          <span className="rounded-full bg-mint/15 px-3 py-1.5 text-right text-[11px] font-extrabold uppercase text-mint">
                            Plan actuel
                            {p.id !== "free" && profile?.premiumUntil ? (
                              <span className="block text-[10px] font-semibold normal-case">jusqu'au {longDate(profile.premiumUntil)}</span>
                            ) : null}
                          </span>
                        ) : (
                          <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-fg/20" />
                        )}
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5">
                        {p.features.slice(0, 4).map((f) => (
                          <p key={f} className="flex items-start gap-1.5 text-[11px] text-muted">
                            <Check size={11} className="mt-0.5 shrink-0 text-mint" /> {f}
                          </p>
                        ))}
                      </div>
                    </motion.button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  setKeyError(null);
                  setOpened(false);
                  setStep("key");
                }}
                className="tap mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-line bg-panel2 text-sm font-bold"
              >
                <KeyRound size={16} className="text-brand2" aria-hidden="true" /> J'ai une clé Premium
              </button>

              <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-[11px] text-muted">
                <ShieldCheck size={13} className="text-mint" aria-hidden="true" /> Paiement sécurisé par Mobile Money
              </p>
            </motion.div>
          )}

          {/* ------- ÉTAPE : PAIEMENT ------- */}
          {step === "pay" && chosen && (
            <motion.div key="pay" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }}>
              <button
                onClick={() => setStep("plans")}
                className="tap mb-6 flex items-center gap-1.5 rounded-full border border-line bg-panel2 px-3.5 py-2 text-xs font-bold text-muted"
              >
                <ArrowLeft size={14} /> Tous les plans
              </button>

              <h1 className="font-display text-3xl font-extrabold tracking-tight">
                {chosen.name} · {chosen.price}
                <span className="text-base font-bold text-muted"> {chosen.per}</span>
              </h1>
              <p className="mt-2 text-sm text-muted">
                {online ? "Tu paies en Mobile Money sur la page sécurisée de notre partenaire Chariow. Premium s'active tout seul, sans clé à copier." : "Moyens de paiement acceptés :"}
              </p>

              <ul className="mt-6 grid grid-cols-2 gap-2.5" aria-label="Moyens de paiement acceptés">
                {PAYMENTS.map((m) => (
                  <li key={m.name} className="overflow-hidden rounded-2xl border border-line shadow-sm">
                    <img
                      src={m.logo}
                      alt={m.name}
                      width={320}
                      height={180}
                      loading="lazy"
                      decoding="async"
                      className="block aspect-[16/9] w-full object-cover"
                    />
                  </li>
                ))}
              </ul>

              {online && chosen.id === current && typeof profile?.premiumUntil === "number" && profile.premiumUntil > Date.now() && (
                <p className="mt-4 rounded-2xl border border-gold/40 bg-gold/10 p-3 text-xs font-semibold leading-relaxed">
                  Ton Premium court jusqu'au {longDate(profile.premiumUntil)}. Le nouveau mois démarre au paiement : les jours restants ne
                  s'ajoutent pas. Le mieux est de renouveler le dernier jour.
                </p>
              )}

              {online && (
                <div className="mt-6 space-y-2.5">
                  <label className="block text-xs font-bold text-muted" htmlFor="pay-phone">
                    Ton numéro Mobile Money
                  </label>
                  <input
                    id="pay-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="07 59 26 09 53"
                    className="w-full rounded-2xl border border-line bg-panel2 px-4 py-3.5 text-base font-semibold outline-none focus:border-brand/50"
                  />
                  <label className="block pt-1 text-xs font-bold text-muted" htmlFor="pay-email">
                    E-mail pour ton reçu <span className="font-semibold">(facultatif)</span>
                  </label>
                  <input
                    id="pay-email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    inputMode="email"
                    autoComplete="email"
                    placeholder="toi@exemple.com"
                    className="w-full rounded-2xl border border-line bg-panel2 px-4 py-3.5 text-sm font-semibold outline-none focus:border-brand/50"
                  />
                </div>
              )}

              <Btn onClick={pay} disabled={processing || (Boolean(online) && !phoneOk)} className="mt-7 w-full py-4 text-base">
                {processing ? (
                  <>
                    <Loader2 size={18} className="animate-spin" /> Ouverture du paiement sécurisé…
                  </>
                ) : (
                  <>
                    {!online && !chosen.chariowUrl ? `Commander sur WhatsApp · ${chosen.price}` : `Payer ${chosen.price}`}
                    {!online && chosen.chariowUrl ? <ExternalLink size={16} aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
                  </>
                )}
              </Btn>

              {payError && <p className="mt-4 text-center text-xs font-semibold text-rose" role="alert">{payError}</p>}

              {online && pending && (
                <Btn variant="soft" onClick={checkPaid} disabled={checking} className="mt-3 w-full">
                  {checking ? <Loader2 size={15} className="animate-spin" /> : null}
                  {checking ? "Vérification…" : "J'ai payé : vérifier maintenant"}
                </Btn>
              )}

              <p className="mt-4 text-center text-[11px] leading-relaxed text-muted">
                {!online && !chosen.chariowUrl
                  ? "Écris-nous sur WhatsApp : on t'envoie le lien de paiement Mobile Money, puis ta clé à coller dans « J'ai une clé »."
                  : online
                  ? "Valide le paiement sur ton téléphone (code secret Mobile Money), puis reviens ici : Premium s'active tout seul. Pas de renouvellement automatique."
                  : "Tu vas payer sur la boutique officielle Ivory Gestion (Chariow). Ta clé Premium arrive par e-mail : reviens ensuite ici et touche « J'ai une clé »."}
              </p>
            </motion.div>
          )}

          {/* ------- ÉTAPE : CLÉ DE LICENCE ------- */}
          {step === "key" && (
            <motion.div key="key" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }}>
              <button
                onClick={() => setStep("plans")}
                className="tap mb-6 flex items-center gap-1.5 rounded-full border border-line bg-panel2 px-3.5 py-2 text-xs font-bold text-muted"
              >
                <ArrowLeft size={14} /> Tous les plans
              </button>

              <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-3xl border border-brand/30 bg-brand/10 text-brand2">
                <KeyRound size={26} aria-hidden="true" />
              </div>
              <h1 className="font-display text-3xl font-extrabold tracking-tight">Active ta clé Premium</h1>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                {opened
                  ? "La page de paiement s'est ouverte. Après le paiement, Chariow t'envoie ta clé par e-mail : copie-la et colle-la ici."
                  : "Colle la clé reçue par e-mail après ton achat sur la boutique Ivory Gestion."}
              </p>

              <form
                className="mt-6"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitKey();
                }}
              >
                <label className="block">
                  <span className="mb-1.5 block text-xs font-bold text-muted">Clé de licence</span>
                  <input
                    value={keyInput}
                    onChange={(e) => setKeyInput(e.target.value)}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    placeholder="Ex : UWT5-1YOI-VK9G-WYQW"
                    aria-invalid={Boolean(keyError)}
                    aria-describedby={keyError ? "key-error" : undefined}
                    className="w-full rounded-2xl border border-line bg-panel2 px-4 py-4 font-mono text-base font-bold uppercase tracking-wider outline-none transition-colors placeholder:normal-case placeholder:tracking-normal placeholder:text-fg/30 focus:border-brand/50"
                  />
                </label>
                {keyError && (
                  <p id="key-error" role="alert" className="mt-2 text-sm font-semibold text-rose">
                    {keyError}
                  </p>
                )}
                <Btn type="submit" disabled={keyBusy || keyInput.trim().length < 8 || licOn === false} className="mt-5 w-full py-4 text-base">
                  {keyBusy ? (
                    <>
                      <Loader2 size={18} className="animate-spin" /> Vérification…
                    </>
                  ) : (
                    <>
                      <Check size={18} aria-hidden="true" /> Activer Premium
                    </>
                  )}
                </Btn>
              </form>

              {licOn === false && (
                <p className="mt-3 text-center text-xs font-semibold text-amber-300">
                  L'activation par clé ouvre très bientôt. Garde ta clé, elle restera valable.
                </p>
              )}

              <p className="mt-6 text-center text-[11px] leading-relaxed text-muted">
                Une clé fonctionne sur 2 téléphones. Pas reçu d'e-mail ? Regarde dans les spams, ou écris au support sur{" "}
                <a href={whatsappLink("Bonjour, j'ai payé Ivory Caisse Premium mais je n'ai pas reçu ma clé.")} target="_blank" rel="noreferrer" className="font-bold text-mint underline underline-offset-2">
                  WhatsApp {CONTACT.whatsapp}
                </a>
                .
              </p>
            </motion.div>
          )}

          {/* ------- BUILD GOOGLE PLAY / APP STORE ------- */}
          {step === "store" && chosen && (
            <motion.div key="store" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }}>
              <button
                onClick={() => setStep("plans")}
                className="tap mb-6 flex items-center gap-1.5 rounded-full border border-line bg-panel2 px-3.5 py-2 text-xs font-bold text-muted"
              >
                <ArrowLeft size={14} /> Tous les plans
              </button>
              <div className="flex min-h-[55dvh] flex-col items-center justify-center text-center">
                <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-[1.7rem] border border-brand/30 bg-brand/10 text-brand2">
                  <Crown size={34} />
                </div>
                <h1 className="font-display text-2xl font-extrabold">Premium arrive sur le store</h1>
                <p className="mt-3 max-w-xs text-sm leading-relaxed text-muted">
                  L'achat {chosen.name} sera proposé ici avec le système de paiement officiel de ton téléphone. La
                  version gratuite reste entièrement utilisable.
                </p>
                <Btn variant="soft" onClick={onClose} className="mt-7 w-full">
                  Continuer avec le plan gratuit
                </Btn>
              </div>
            </motion.div>
          )}

          {/* ------- ÉTAPE : SUCCÈS ------- */}
          {step === "success" && (
            <motion.div
              key="ok"
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              className="flex min-h-[70dvh] flex-col items-center justify-center text-center"
            >
              <motion.div
                initial={{ scale: 0, rotate: -30 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: "spring", stiffness: 220, damping: 13, delay: 0.1 }}
                className="mb-6 flex h-24 w-24 items-center justify-center rounded-[2rem] bg-gradient-to-br from-action to-action2 shadow-[0_24px_60px_-16px_rgba(255,122,26,0.8)]"
              >
                <Crown size={44} className="text-white" />
              </motion.div>
              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}>
                <h1 className="font-display text-3xl font-extrabold tracking-tight">
                  Bienvenue dans <span className="text-brand2">Premium !</span>
                </h1>
                <p className="mx-auto mt-3 max-w-xs text-sm leading-relaxed text-muted">
                  Relances, marges par article, reçu à ton nom, équipe illimitée, historique complet, exports : tout est débloqué. Au travail !
                </p>
              </motion.div>
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.45 }}
                className="mt-10 w-full"
              >
                <Btn onClick={onClose} className="w-full py-4 text-base">
                  C'est parti <Check size={18} />
                </Btn>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
