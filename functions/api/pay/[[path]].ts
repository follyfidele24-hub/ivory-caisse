import { CORS, json, type Ctx } from "../../_lib.ts";
/* Paiement direct (CinetPay) non branché : l'app passe par Chariow ou WhatsApp. */
export const onRequest = async ({ request }: Ctx) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (new URL(request.url).pathname.endsWith("/status")) return json(200, { enabled: false });
  return json(503, { ok: false, error: "Paiement direct indisponible" });
};
