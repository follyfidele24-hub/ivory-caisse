import { useEffect, useState } from "react";
import { Cloud, CloudOff, Copy, Link2, Lock, MessageCircle, RefreshCw, Smartphone, UserPlus } from "lucide-react";
import { useStore } from "../lib/store";
import { cloudReady } from "../lib/sync/fb";
import { buildBackup, saveBackup } from "../lib/backup";
import { preloadOwnerLogin, type Invite } from "../lib/sync/shop";
import { Btn, Sheet } from "./ui";

/** Le patron met sa boutique en ligne et invite ses vendeurs, chacun sur son téléphone. */
export default function ShopCard({ onPremium, notify }: { onPremium: () => void; notify: (m: string) => void }) {
  const { profile, shopLink, syncStatus, connectShop, inviteStaff, staff, txns, debts, products, sellers } = useStore();
  const [busy, setBusy] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [invite, setInvite] = useState<(Invite & { name: string }) | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    if (!invite) return setQr(null);
    let alive = true;
    import("qrcode").then((Q) =>
      Q.toDataURL(invite.link, { margin: 1, width: 360, errorCorrectionLevel: "M" }).then((url) => alive && setQr(url)),
    );
    return () => {
      alive = false;
    };
  }, [invite]);

  if (!cloudReady) return null;
  const isFree = profile?.plan === "free";

  const connect = async () => {
    setBusy(true);
    const r = await connectShop();
    setBusy(false);
    if (!r.ok) {
      if (r.why === "premium") onPremium();
      else notify(r.why);
      return;
    }
    notify(r.created ? "Ta boutique est en ligne. Invite tes vendeurs !" : "Téléphone relié à ta boutique");
  };

  const sendInvite = async () => {
    setErr(null);
    setBusy(true);
    const r = await inviteStaff(name);
    setBusy(false);
    if (!r.ok) return setErr(r.why);
    setInvite({ ...r.invite, name: name.trim() });
    setName("");
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(`${label} copié`);
    } catch {
      notify("Copie impossible — recopie-le à la main");
    }
  };

  const status = syncStatus.error
    ? { label: "Problème de synchro", tone: "text-rose", icon: CloudOff }
    : !syncStatus.online
      ? { label: syncStatus.pending ? `Hors ligne · ${syncStatus.pending} en attente` : "Hors ligne · tout part au retour du réseau", tone: "text-muted", icon: CloudOff }
      : syncStatus.pending
        ? { label: `Envoi en cours · ${syncStatus.pending}`, tone: "text-brand2", icon: RefreshCw }
        : { label: "En ligne · tout est à jour", tone: "text-mint", icon: Cloud };

  return (
    <>
      <p className="mb-2 text-xs font-bold uppercase tracking-[0.14em] text-muted">Boutique connectée</p>
      <div className="card mb-4 p-4" data-testid="shop-card">
        <div className="flex items-center gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-mint/25 bg-mint/10 text-mint">
            <Smartphone size={16} />
          </div>
          <div className="flex-1">
            <p className="text-sm font-bold">{shopLink ? shopLink.shopName : "Tous tes vendeurs, chacun sur son téléphone"}</p>
            {shopLink ? (
              <p className={`flex items-center gap-1.5 text-xs font-semibold ${status.tone}`} data-testid="sync-status">
                <status.icon size={12} aria-hidden="true" /> {status.label}
              </p>
            ) : (
              <p className="text-xs leading-relaxed text-muted">Une seule caisse pour toute l'équipe. Tu suis chaque vente en direct, même en voyage.</p>
            )}
          </div>
        </div>

        {!shopLink && (
          <Btn
            variant={isFree ? "soft" : "brand"}
            className="mt-4 w-full"
            disabled={busy}
            onClick={() => {
              if (isFree) return onPremium();
              void preloadOwnerLogin().catch(() => undefined);
              setConfirmReplace(true);
            }}
          >
            {isFree ? <Lock size={15} /> : <Link2 size={15} />}
            {isFree ? "Réservé au Premium — Débloquer" : busy ? "Connexion…" : "Connecter ma boutique avec Google"}
          </Btn>
        )}

        {shopLink?.role === "owner" && syncStatus.paused && (
          <div className="mt-4 rounded-2xl border border-gold/40 bg-gold/10 p-3.5" data-testid="shop-paused">
            <p className="text-sm font-bold">Ta boutique connectée est en pause</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Ton Premium est terminé. Tes vendeurs continuent d'encaisser ; leurs ventes t'attendent sur leurs téléphones
              {syncStatus.pending ? ` (et ${syncStatus.pending} envoi(s) sur celui-ci)` : ""}. Tout arrive dès que tu renouvelles.
            </p>
            <Btn className="mt-3 w-full" onClick={onPremium}>
              Renouveler le Premium
            </Btn>
          </div>
        )}

        {shopLink?.role === "owner" && !syncStatus.paused && (
          <>
            <Btn variant="mint" className="mt-4 w-full" onClick={() => setInviteOpen(true)}>
              <UserPlus size={15} /> Inviter un vendeur
            </Btn>
            <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
              {staff.length
                ? `${staff.filter((s) => s.active).length} vendeur(s) actif(s). Pour couper un téléphone, suspends l'accès du vendeur dans « Équipe » : il est bloqué même à distance.`
                : "Ton vendeur scanne le QR code avec l'appareil photo de son téléphone, choisit son PIN, et commence à vendre."}
            </p>
          </>
        )}
      </div>

      <Sheet open={confirmReplace} onClose={() => setConfirmReplace(false)}>
        <h2 className="text-center font-display text-xl font-extrabold">Relier ce téléphone ?</h2>
        <p className="mx-auto mt-2 max-w-xs text-center text-sm text-muted">
          Nouvelle boutique : elle est créée avec les {txns.length} mouvement(s) de ce téléphone.
          Boutique déjà en ligne (autre téléphone à toi) : ce téléphone récupère ses ventes et ses données locales sont remplacées.
        </p>
        {txns.length > 0 && (
          <Btn
            variant="soft"
            className="mt-4 w-full"
            onClick={() =>
              void saveBackup(buildBackup({ profile, txns, debts, products, sellers }))
                .then((r) => r !== "cancelled" && notify("Sauvegarde faite, tu peux continuer"))
                .catch(() => notify("Sauvegarde impossible sur ce téléphone"))
            }
          >
            Sauvegarder d'abord ce téléphone
          </Btn>
        )}
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <Btn variant="soft" onClick={() => setConfirmReplace(false)}>Annuler</Btn>
          <Btn onClick={() => { setConfirmReplace(false); void connect(); }}>Continuer</Btn>
        </div>
      </Sheet>

      <Sheet open={inviteOpen} onClose={() => { setInviteOpen(false); setInvite(null); setErr(null); }}>
            {!invite ? (
              <>
                <h2 className="text-center font-display text-xl font-extrabold">Inviter un vendeur</h2>
                <p className="mx-auto mt-2 max-w-xs text-center text-sm text-muted">Son prénom apparaîtra sur chacune de ses ventes.</p>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Prénom (ex : Awa)"
                  aria-label="Prénom du vendeur"
                  className="mt-5 w-full rounded-2xl border border-line bg-panel2 px-4 py-3.5 text-sm font-semibold outline-none focus:border-brand/50"
                />
                {err && <p className="mt-2 text-center text-xs font-bold text-rose">{err}</p>}
                <Btn className="mt-4 w-full" disabled={busy || name.trim().length < 2} onClick={sendInvite}>
                  {busy ? "Création…" : "Créer l'invitation"}
                </Btn>
              </>
            ) : (
              <>
                <h2 className="text-center font-display text-xl font-extrabold">Invitation pour {invite.name}</h2>
                <p className="mx-auto mt-2 max-w-xs text-center text-sm text-muted">
                  {invite.name} scanne ce QR code avec l'appareil photo de son téléphone. Valable 48 h, une seule fois.
                </p>
                <div className="mx-auto mt-4 flex h-48 w-48 items-center justify-center rounded-2xl bg-white p-2">
                  {qr ? <img src={qr} alt={`QR code d'invitation pour ${invite.name}`} className="h-full w-full" /> : null}
                </div>
                <p className="mt-3 text-center text-[11px] font-bold uppercase tracking-[0.14em] text-muted">ou le code</p>
                <p data-testid="invite-code" className="select-all text-center font-mono text-2xl font-extrabold tracking-[0.2em]">
                  {invite.code.slice(0, 4)}-{invite.code.slice(4)}
                </p>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <Btn variant="soft" className="!py-3" onClick={() => copy(invite.link, "Lien")}>
                    <Copy size={14} /> Copier le lien
                  </Btn>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(`Rejoins la caisse de ${shopLink?.shopName ?? "la boutique"} sur Ivory Caisse : ${invite.link}`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="tap btn-press flex items-center justify-center gap-2 rounded-2xl border border-line bg-panel2 px-3 py-3 text-sm font-bold text-cream"
                  >
                    <MessageCircle size={14} /> WhatsApp
                  </a>
                </div>
                <Btn variant="ghost" className="mt-2 w-full" onClick={() => setInvite(null)}>
                  Inviter quelqu'un d'autre
                </Btn>
              </>
            )}
      </Sheet>
    </>
  );
}
