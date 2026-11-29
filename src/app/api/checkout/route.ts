import { trackConversion } from "@/server/traffic-route";
import { handleCheckout } from "@/server/api";
import { getDeps } from "@/server/runtime";
import { readJson, send, tooMany } from "@/server/route-utils";
export async function POST(req: Request) { const l = await tooMany(req, "checkout", 20, 600); if (l) return l; const out = await handleCheckout(await getDeps(), await readJson(req).catch(() => null)); trackConversion(req, "order", out); return send(out); }
