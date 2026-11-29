import { adminGuard, send } from "@/server/route-utils";
import { getRepo } from "@/server/runtime";
import { queueHealth, trafficSummary } from "@/server/traffic";

export const dynamic = "force-dynamic";

/** Owner and manager only: the permission is decided by the URL (/site/settings/...) in authorize(), like every other admin route. */
export async function GET(req: Request) {
  const denied = await adminGuard(req); if (denied) return denied;
  const days = Number(new URL(req.url).searchParams.get("days") ?? 30), repo = await getRepo();
  return send({ status: 200, body: { ...(await trafficSummary(repo, days)), health: await queueHealth(repo) } });
}
