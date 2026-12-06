import { useState } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, ArrowRight, KeyRound, Store } from "lucide-react";
import { useStore, weakPin } from "../lib/store";
import { normalizeInvite } from "../lib/sync/invite";
import { joinShop, type JoinResult } from "../lib/sync/shop";
import { BrandMark, Btn } from "./ui";
import PinPad from "./PinPad";

/** Un vendeur rejoint la boutique de son patron : code (ou lien scanné), puis son PIN sur ce téléphone. */
export default function JoinShop({ initialCode = "", onCancel }: { initialCode?: string; onCancel: () => void }) {
  const { finishJoin } = useStore();
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [joined, setJoined] = useState<JoinResult | null>(null);
  const [first, setFirst] = useState<string | null>(null);

  const ok = normalizeInvite(code).length === 8;

  const join = async () => {
    setErr(null);
    setBusy(true);
    try {
      setJoined(await joinShop(code));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Impossible de rejoindre la boutique");
    } finally {
      setBusy(false);
    }
  };

  const onPin = (pin: string) => {
    if (!first) {
      if (weakPin(pin)) {
        setErr("PIN trop simple : évite 1234, 0000, 1212…");
        return false;
      }
      setErr(null);
      setFirst(pin);
      return true;
    }
    if (pin !== first) {
      setErr("Les deux PIN sont différents, recommence");
      setFirst(null);
      return false;
    }
    finishJoin(joined!, pin);
    return true;
  };

  return (
    <div className="noise relative flex min-h-dvh flex-col bg-ink px-6">
      <div className="pointer-events-none absolute -top-32 left-1/2 h-80 w-80 -translate-x-1/2 rounded-full bg-mint/12 blur-[100px]" />
      <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col pt-16">
        <button onClick={onCancel} className="tap mb-8 flex items-center gap-1 self-start text-xs font-bold text-muted">
          <ArrowLeft size={14} aria-hidden="true" /> Retour
        </button>
        <BrandMark size={56} className="mb-5" />

        {!joined ? (
          <motion.div key="code" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
            <h1 className="font-display text-3xl font-extrabold tracking-tight">Rejoindre la boutique</h1>
            <p className="mt-2 text-sm text-muted">Tape le code que ton patron t'a donné, ou scanne son QR code avec l'appareil photo.</p>
            <label htmlFor="join-code" className="mt-8 block text-xs font-bold text-muted">
              Code d'invitation
            </label>
            <input
              id="join-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Ex : K7P2-M9XA"
              autoCapitalize="characters"
              autoComplete="off"
              className="mt-2 w-full rounded-2xl border border-line bg-panel2 px-4 py-4 text-center font-mono text-xl font-extrabold tracking-[0.2em] outline-none focus:border-brand/50"
            />
            {err && <p className="mt-3 text-center text-sm font-bold text-rose" role="alert">{err}</p>}
            <Btn className="mt-6 w-full py-4 text-base" disabled={!ok || busy} onClick={join}>
              {busy ? "Vérification…" : "Rejoindre"} <ArrowRight size={18} />
            </Btn>
          </motion.div>
        ) : (
          <motion.div key="pin" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-center">
            <p className="flex items-center gap-1.5 rounded-full border border-mint/30 bg-mint/10 px-3 py-1 text-xs font-bold text-mint">
              <Store size={12} aria-hidden="true" /> {joined.shopName}
            </p>
            <h1 className="mt-4 text-center font-display text-2xl font-extrabold tracking-tight">Bienvenue, {joined.name} !</h1>
            <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-muted">
              <KeyRound size={11} aria-hidden="true" /> {first ? "Confirme ton PIN" : "Choisis ton PIN à 4 chiffres"}
            </p>
            <PinPad key={first ? "b" : "a"} onComplete={onPin} error={err} />
            <p className="mt-4 max-w-xs text-center text-[11px] text-muted">Ton PIN reste sur ce téléphone. Il ouvre ta caisse, personne d'autre ne le connaît.</p>
          </motion.div>
        )}
      </div>
    </div>
  );
}
