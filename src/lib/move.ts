/**
 * Déménagement Netlify → Cloudflare.
 * Les données d'une PWA vivent dans le navigateur, attachées à l'adresse : changer d'adresse les laisse derrière.
 * L'ancienne adresse ouvre la nouvelle dans une fenêtre et lui envoie tout par postMessage, sans serveur.
 * La nouvelle n'accepte que l'ancienne adresse comme expéditeur et n'écrase jamais une caisse déjà remplie.
 */

export const OLD_ORIGIN = "https://ivory-caisse.netlify.app";
export const NEW_ORIGIN = "https://ivory-caisse.pages.dev";
export const MOVE_VERSION = 1;
export const MOVE_PARAM = "demenagement";
export const MOVED_KEY = "ivorycaisse_moved";

const PREFIX = "ivorycaisse_";
const STORE_KEY = "ivorycaisse_v4";
/** Liaison boutique (session Firebase propre à l'adresse) et compteurs de visite : ne déménagent pas. */
const STAY = new Set(["ivorycaisse_shop", "ivorycaisse_fresh_join", "ivorycaisse_sid", "ivorycaisse_sping", MOVED_KEY]);

export type MoveData = Record<string, string>;

export type MoveMsg =
  | { type: "ivc-move-ready" }
  | { type: "ivc-move"; v: number; data: MoveData }
  | { type: "ivc-move-done" }
  | { type: "ivc-move-refused" };

export function isOldHost(hostname: string): boolean {
  return hostname.endsWith(".netlify.app");
}

const movable = (k: string) => k.startsWith(PREFIX) && !STAY.has(k);

export function pickForMove(all: Record<string, string>): MoveData {
  const out: MoveData = {};
  for (const [k, v] of Object.entries(all)) if (movable(k)) out[k] = v;
  return out;
}

/** Lit le message reçu par la nouvelle adresse ; null s'il ne vient pas de l'ancienne ou s'il est mal formé. */
export function readMove(msg: unknown, origin: string): MoveData | null {
  if (origin !== OLD_ORIGIN || !msg || typeof msg !== "object") return null;
  const m = msg as { type?: unknown; v?: unknown; data?: unknown };
  if (m.type !== "ivc-move" || m.v !== MOVE_VERSION || !m.data || typeof m.data !== "object") return null;
  const data = m.data as Record<string, unknown>;
  const out: MoveData = {};
  for (const [k, v] of Object.entries(data)) {
    if (!movable(k) || typeof v !== "string") return null;
    out[k] = v;
  }
  return typeof out[STORE_KEY] === "string" ? out : null;
}

/** La nouvelle adresse accepte si elle est vide ou ne contient que les données d'exemple. */
export function targetAccepts(raw: string | null): boolean {
  if (!raw) return true;
  try {
    const p = JSON.parse(raw) as { profile?: { demo?: boolean } | null; txns?: unknown[]; debts?: unknown[]; products?: unknown[]; journal?: { action?: string }[] };
    /* Une vraie saisie laisse toujours une ligne au journal, même si les données d'exemple sont encore là */
    const real = p.journal?.some((j) => ["sale", "expense", "debt", "product", "stock"].includes(j.action ?? ""));
    if (p.profile?.demo && !real) return true;
    return !(p.txns?.length || p.debts?.length || p.products?.length);
  } catch {
    return false;
  }
}

/* ---------- Côté navigateur ---------- */

function readAll(): Record<string, string> {
  const all: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k) all[k] = localStorage.getItem(k) ?? "";
  }
  return all;
}

export type MoveOutcome = "done" | "refused" | "blocked" | "timeout";

/**
 * Ancienne adresse : ouvre la nouvelle et lui envoie les données. À appeler dans un clic (sinon la fenêtre est bloquée).
 */
export function sendMove(timeoutMs = 30_000): Promise<MoveOutcome> {
  const w = window.open(`${NEW_ORIGIN}/?${MOVE_PARAM}=1`, "_blank");
  if (!w) return Promise.resolve("blocked");
  return new Promise((resolve) => {
    const finish = (r: MoveOutcome) => {
      window.removeEventListener("message", onMsg);
      clearTimeout(timer);
      resolve(r);
    };
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== NEW_ORIGIN || e.source !== w) return;
      const type = (e.data as { type?: string } | null)?.type;
      if (type === "ivc-move-ready") {
        const msg: MoveMsg = { type: "ivc-move", v: MOVE_VERSION, data: pickForMove(readAll()) };
        w.postMessage(msg, NEW_ORIGIN);
      } else if (type === "ivc-move-done") {
        try {
          localStorage.setItem(MOVED_KEY, String(Date.now()));
        } catch {
          /* ignore */
        }
        finish("done");
      } else if (type === "ivc-move-refused") {
        finish("refused");
      }
    };
    const timer = setTimeout(() => finish("timeout"), timeoutMs);
    window.addEventListener("message", onMsg);
  });
}

/** Nouvelle adresse : ouverte par l'ancienne avec ?demenagement=1 ? */
export function isMoveTarget(href: string, opener: unknown): boolean {
  try {
    return new URL(href).searchParams.get(MOVE_PARAM) === "1" && Boolean(opener);
  } catch {
    return false;
  }
}

/**
 * Nouvelle adresse : signale qu'elle est prête, reçoit les données, les écrit, puis recharge l'app.
 */
export function receiveMove(timeoutMs = 20_000): Promise<MoveOutcome> {
  const opener = window.opener as Window | null;
  if (!opener) return Promise.resolve("blocked");
  return new Promise((resolve) => {
    const finish = (r: MoveOutcome) => {
      window.removeEventListener("message", onMsg);
      clearTimeout(timer);
      resolve(r);
    };
    const reply = (type: "ivc-move-done" | "ivc-move-refused") => opener.postMessage({ type } satisfies MoveMsg, OLD_ORIGIN);
    const onMsg = (e: MessageEvent) => {
      if (e.source !== opener) return;
      const data = readMove(e.data, e.origin);
      if (!data) return;
      if (!targetAccepts(localStorage.getItem(STORE_KEY))) {
        reply("ivc-move-refused");
        finish("refused");
        return;
      }
      try {
        for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v);
      } catch {
        finish("timeout");
        return;
      }
      reply("ivc-move-done");
      finish("done");
    };
    const timer = setTimeout(() => finish("timeout"), timeoutMs);
    window.addEventListener("message", onMsg);
    opener.postMessage({ type: "ivc-move-ready" } satisfies MoveMsg, OLD_ORIGIN);
  });
}
