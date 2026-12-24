import { Cloud, CloudOff, RefreshCw } from "lucide-react";
import { useStore } from "../lib/store";

/** État de la boutique connectée, discret, en haut de la caisse. */
export default function SyncBadge() {
  const { shopLink, syncStatus } = useStore();
  if (!shopLink) return null;
  const s = syncStatus;
  const v = s.paused
    ? {
        t: shopLink.role === "owner" ? "Boutique en pause · renouvelle ton Premium" : "Synchro en pause · tes ventes restent ici",
        c: "border-gold/40 bg-gold/10 text-gold",
        I: CloudOff,
      }
    : s.error
    ? { t: "Synchro en pause", c: "border-rose/30 bg-rose/10 text-rose", I: CloudOff }
    : !s.online
      ? { t: s.pending ? `Hors ligne · ${s.pending} en attente` : "Hors ligne · tes ventes partiront au retour du réseau", c: "border-line bg-panel text-muted", I: CloudOff }
      : s.rejected
        ? { t: `${s.rejected} ligne(s) non reçues par la boutique · préviens le patron`, c: "border-rose/30 bg-rose/10 text-rose", I: CloudOff }
      : s.pending
        ? { t: `Envoi · ${s.pending}`, c: "border-brand/30 bg-brand/10 text-brand2", I: RefreshCw }
        : { t: `${shopLink.shopName} · en ligne`, c: "border-mint/30 bg-mint/10 text-mint", I: Cloud };
  return (
    <div className="mb-3 flex justify-center" role="status" aria-live="polite">
      <span data-testid="sync-badge" className={`flex max-w-full items-center gap-1.5 truncate rounded-full border px-3 py-1 text-[11px] font-bold ${v.c}`}>
        <v.I size={11} aria-hidden="true" /> {v.t}
      </span>
    </div>
  );
}
