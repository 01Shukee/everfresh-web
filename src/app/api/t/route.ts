import { after } from "next/server";
import { rateLimit } from "@/server/ratelimit";
import { clientId } from "@/server/route-utils";
import { getRepo } from "@/server/runtime";
import { allowAnalyticsWrite, recordHit } from "@/server/traffic";

export const dynamic = "force-dynamic";
const done = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

/** Page-view beacon. It answers at once (204) and counts afterwards. It is the first thing to be dropped when the server is busy, and it ignores browsers that ask not to be tracked, other websites, and robots. */
export async function POST(req: Request) {
  try {
    if (req.headers.get("dnt") === "1" || req.headers.get("sec-gpc") === "1") return done();
    const origin = req.headers.get("origin");
    if (origin) { let host = ""; try { host = new URL(origin).host; } catch { /* ignore */ } if (host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))) return done(); }
    const ip = clientId(req);
    if (!rateLimit(`t:${ip}`, 120, 60_000)) return done();      // one visitor cannot flood the counters
    if (!allowAnalyticsWrite()) return done();                   // busy server: shed analytics first
    const text = await req.text(); if (text.length > 1024) return done();
    const b = JSON.parse(text) as Record<string, unknown>;
    const ua = req.headers.get("user-agent") ?? "", country = req.headers.get("x-vercel-ip-country") ?? req.headers.get("cf-ipcountry") ?? "";
    after(async () => { try { await recordHit(await getRepo(), { path: b.p, referrerHost: b.r, utmSource: b.us, utmCampaign: b.uc, entry: b.e === true, ip, ua, country }); } catch { /* never matters to the visitor */ } });
  } catch { /* never matters to the visitor */ }
  return done();
}
