/* Cloudflare Pages Functions — utilitaires communs (remplace les fonctions Netlify) */
export interface KVNamespace {
  get(key: string, type: "json"): Promise<unknown>;
  put(key: string, value: string): Promise<void>;
  list(opts: { prefix?: string; cursor?: string }): Promise<{ keys: { name: string }[]; list_complete: boolean; cursor?: string }>;
}
export interface Env {
  IVORY_KV: KVNamespace;
  CHARIOW_API_KEY?: string;
  CHARIOW_API_BASE?: string;
  CHECKOUT_FALLBACK_EMAIL?: string;
  PUBLIC_ORIGIN?: string;
  /** Empreinte SHA-256 du code administrateur du compteur */
  STATS_ADMIN_HASH?: string;
}
export const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, x-admin-key",
  "Access-Control-Max-Age": "86400",
};
export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...CORS },
  });
export type Ctx = { request: Request; env: Env };
