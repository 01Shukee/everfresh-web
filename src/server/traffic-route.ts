import { after } from "next/server";
import { cookie } from "./route-utils";
import { getRepo } from "./runtime";
import { recordConversion } from "./traffic";

/** After a successful order, application, enquiry or message, credit it to the source the visitor arrived from (the ef_src cookie holds only a source label such as "Instagram").
 *  It runs after the reply has been sent, so it can never slow down or break the customer's request. */
export function trackConversion(req: Request, kind: "order" | "application" | "enquiry" | "message", out: unknown) {
  try {
    const o = out as { status?: number; body?: { orderNumber?: unknown; ref?: unknown; id?: unknown } };
    if (o?.status !== 200 && o?.status !== 201) return;
    const ref = String(o.body?.orderNumber ?? o.body?.ref ?? o.body?.id ?? ""); if (!ref || ref === "undefined") return;
    const src = decodeURIComponent(cookie(req, "ef_src") ?? "");
    after(async () => { try { await recordConversion(await getRepo(), kind, ref, src); } catch { /* counting must never matter to the customer */ } });
  } catch { /* ignore */ }
}
