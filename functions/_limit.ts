/**
 * Limite de demandes par adresse IP, avec le cache Cloudflare : aucune écriture KV
 * (le plan gratuit n'en permet que 1 000 par jour, partagées avec les paiements).
 * Approximatif et propre à chaque centre de données. En cas de panne du cache, on laisse passer.
 */
interface EdgeCache {
  match(r: Request): Promise<Response | undefined>;
  put(r: Request, res: Response): Promise<void>;
}
const edge = () => (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches?.default;

/** Mémoire de l'instance : compte juste même si le cache est lent ou absent (perdue au redémarrage, sans gravité). */
const local = new Map<string, number>();

const keyOf = (name: string, request: Request, windowS: number, now: number) =>
  new Request(`${new URL(request.url).origin}/__limite/${name}/${encodeURIComponent(request.headers.get("CF-Connecting-IP") ?? "inconnue")}/${Math.floor(now / 1000 / windowS)}`);

async function count(name: string, request: Request, windowS: number, now: number) {
  const k = keyOf(name, request, windowS, now);
  const mine = local.get(k.url) ?? 0;
  const hit = await edge()?.match(k).catch(() => undefined);
  return Math.max(mine, hit ? Number(await hit.text()) || 0 : 0);
}

/** true si la limite est déjà atteinte (ne compte pas la demande) */
export async function overLimit(name: string, request: Request, max: number, windowS = 3600, now = Date.now()): Promise<boolean> {
  try {
    return (await count(name, request, windowS, now)) >= max;
  } catch {
    return false;
  }
}

/** Compte la demande ; true si elle dépasse la limite */
export async function tooMany(name: string, request: Request, max: number, windowS = 3600, now = Date.now()): Promise<boolean> {
  try {
    const n = (await count(name, request, windowS, now)) + 1;
    if (n > max) return true;
    if (local.size > 5000) local.clear();
    local.set(keyOf(name, request, windowS, now).url, n);
    await edge()?.put(keyOf(name, request, windowS, now), new Response(String(n), { headers: { "Cache-Control": `max-age=${windowS}` } }));
    return false;
  } catch {
    return false;
  }
}
