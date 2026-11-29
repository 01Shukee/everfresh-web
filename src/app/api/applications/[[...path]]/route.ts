import { trackConversion } from "@/server/traffic-route";
import { applicationsApi } from "@/server/voc/api";
import { getVocDeps } from "@/server/runtime";
import { readJson, sendOut, tooMany } from "@/server/route-utils";
type Ctx = { params: Promise<{ path?: string[] }> };
async function run(req: Request, ctx: Ctx) {
  const path = (await ctx.params).path ?? []; const l = req.method === "POST" ? await tooMany(req, path.length ? "app-pay" : "app-create", path.length ? 30 : 10, 3600) : null; if (l) return l; const body = req.method === "GET" ? null : await readJson(req, path[1] === "form" ? 4_300_000 : 65_536).catch(() => null);
  const out = await applicationsApi(await getVocDeps(), req.method, path, body, new URL(req.url).searchParams);
  if (req.method === "POST" && path.length === 0) trackConversion(req, "application", out);
  return sendOut(out);
}
export const GET = run; export const POST = run; export const PUT = run;
