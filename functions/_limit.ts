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

const keyOf = (name: string, request: Request, windowS: number, now: number) =>
  new Request(`https://limite.ivory-caisse.pages.dev/${name}/${encodeURIComponent(request.headers.get("CF-Connecting-IP") ?? "inconnue")}/${Math.floor(now / 1000 / windowS)}`);

async function count(name: string, request: Request, windowS: number, now: number) {
  const c = edge();
  if (!c) return 0;
  const hit = await c.match(keyOf(name, request, windowS, now));
  return hit ? Number(await hit.text()) || 0 : 0;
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
    await edge()?.put(keyOf(name, request, windowS, now), new Response(String(n), { headers: { "Cache-Control": `max-age=${windowS}` } }));
    return false;
  } catch {
    return false;
  }
}
