"use client";
import { useCallback, useEffect, useState } from "react";
import { PUBLIC_PATHS } from "@/lib/traffic-source";
import { api } from "./shared";

type Row = { name: string; count: number };
interface Summary {
  days: number; from: string; daily: { day: string; views: number; visitors: number; sessions: number }[];
  totals: { views: number; visitors: number; sessions: number; orders: number; applications: number; enquiries: number; messages: number };
  pages: Row[]; sources: Row[]; campaigns: Row[]; devices: Row[]; countries: Row[]; hours: number[];
  bySource: { name: string; sessions: number; orders: number; applications: number; enquiries: number; messages: number }[];
  health: { emailWaiting: number; emailFailed: number; emailNotConfigured: number; oldestWaitingMinutes: number; analyticsDropped: number };
}
const n = (v: number) => v.toLocaleString("en-NG");
const country = (cc: string) => { try { return cc === "??" ? "Unknown" : new Intl.DisplayNames(["en"], { type: "region" }).of(cc) ?? cc; } catch { return cc; } };

function Bars({ values, labels, height = 90 }: { values: number[]; labels: string[]; height?: number }) {
  const max = Math.max(1, ...values);
  return (
    <div role="img" aria-label={`Bar chart, highest value ${n(max)}`} style={{ display: "flex", alignItems: "flex-end", gap: 2, height, margin: "8px 0 4px" }}>
      {values.map((v, i) => <div key={i} title={`${labels[i]}: ${n(v)}`} style={{ flex: 1, minWidth: 2, height: `${Math.max(v ? 4 : 1, (v / max) * 100)}%`, background: v ? "var(--green, #1f6b3a)" : "#ddd", borderRadius: "2px 2px 0 0" }} />)}
    </div>
  );
}
const Table = ({ title, rows, fmt = (s: string) => s }: { title: string; rows: Row[]; fmt?: (s: string) => string }) => (
  <section style={{ minWidth: 0 }}><h3 className="serif">{title}</h3>
    {rows.length ? <table className="atable"><tbody>{rows.map((r) => <tr key={r.name}><td>{fmt(r.name)}</td><td style={{ textAlign: "right" }}>{n(r.count)}</td></tr>)}</tbody></table> : <p className="small">Nothing yet.</p>}
  </section>
);
const Card = ({ label, value, note }: { label: string; value: string; note?: string }) => (
  <div style={{ background: "#fff", borderRadius: 12, padding: "12px 14px", minWidth: 130, flex: "1 1 130px" }}><div className="small">{label}</div><div className="serif" style={{ fontSize: "1.7rem" }}>{value}</div>{note && <div className="small">{note}</div>}</div>
);

export function AdminTraffic() {
  const [days, setDays] = useState(30); const [d, setD] = useState<Summary | null>(null); const [err, setErr] = useState("");
  const load = useCallback(async () => { setErr(""); const r = await api(`/api/admin/site/settings/traffic?days=${days}`); if (r.ok) setD(r.json as Summary); else setErr(r.json?.error ?? "Could not load traffic."); }, [days]);
  useEffect(() => { void load(); }, [load]);
  const [page, setPage] = useState("/"); const [src, setSrc] = useState("instagram"); const [camp, setCamp] = useState(""); const [copied, setCopied] = useState(false);
  const link = typeof location === "undefined" ? "" : `${location.origin}${page}?utm_source=${encodeURIComponent(src.trim() || "source")}${camp.trim() ? `&utm_campaign=${encodeURIComponent(camp.trim())}` : ""}`;

  if (err) return <section><p className="alert" role="alert">{err}</p></section>;
  if (!d) return <section><p className="small">Loading traffic…</p></section>;
  const t = d.totals, h = d.health, busiest = d.hours.map((v, i) => ({ i, v })).sort((a, b) => b.v - a.v).slice(0, 3).filter((x) => x.v > 0);
  const hr = (i: number) => `${i % 12 === 0 ? 12 : i % 12}${i < 12 ? "am" : "pm"}`;
  return (
    <section aria-labelledby="tr">
      <div className="bar"><h2 id="tr" className="serif">Traffic</h2>
        <label className="small">Period <select value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={365}>Last 12 months</option></select></label></div>
      <p className="small">Counts only: no names, no IP addresses. Times are Nigeria time. Visitors are counted once per day, so a returning person counts again on another day. Robots are ignored.</p>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, margin: "10px 0" }}>
        <Card label="Page views" value={n(t.views)} /><Card label="Visitors (daily, added up)" value={n(t.visitors)} /><Card label="Visits (sessions)" value={n(t.sessions)} />
        <Card label="Orders started" value={n(t.orders)} /><Card label="Applications" value={n(t.applications)} /><Card label="Catering enquiries" value={n(t.enquiries)} /><Card label="Contact messages" value={n(t.messages)} />
      </div>

      <h3 className="serif">Page views per day</h3>
      <Bars values={d.daily.map((x) => x.views)} labels={d.daily.map((x) => x.day)} />
      <div className="small" style={{ display: "flex", justifyContent: "space-between" }}><span>{d.daily[0]?.day}</span><span>{d.daily[d.daily.length - 1]?.day}</span></div>

      <h3 className="serif">Where visitors come from, and what they did</h3>
      {d.bySource.length ? <div className="tablewrap"><table className="atable"><thead><tr><th>Source</th><th>Visits</th><th>Orders</th><th>Applications</th><th>Enquiries</th><th>Messages</th></tr></thead>
        <tbody>{d.bySource.map((r) => <tr key={r.name}><td>{r.name}</td><td>{n(r.sessions)}</td><td>{n(r.orders)}</td><td>{n(r.applications)}</td><td>{n(r.enquiries)}</td><td>{n(r.messages)}</td></tr>)}</tbody></table></div> : <p className="small">No visits counted yet. Visits appear here a few seconds after someone opens the website.</p>}
      <p className="small">&ldquo;Direct&rdquo; means the person typed the address, used a bookmark, or came from an app that hides where it came from. &ldquo;Unknown&rdquo; means an order or enquiry arrived without a recorded source.</p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16 }}>
        <Table title="Most visited pages" rows={d.pages} /><Table title="Campaigns" rows={d.campaigns} /><Table title="Devices" rows={d.devices} /><Table title="Countries" rows={d.countries} fmt={country} />
      </div>

      <h3 className="serif">Busiest hours</h3>
      <Bars values={d.hours} labels={d.hours.map((_, i) => hr(i))} height={70} />
      <p className="small">{busiest.length ? `Busiest: ${busiest.map((x) => `${hr(x.i)} (${n(x.v)} views)`).join(", ")}. ` : ""}Left is midnight, right is 11pm.</p>

      <h3 className="serif">Track a link you share</h3>
      <p className="small">Make a link for a post, a flyer QR code or a message. When people open it, the visit and any orders or enquiries that follow are credited to the source you name.</p>
      <div className="grid-f">
        <label className="field"><span>Page</span><select value={page} onChange={(e) => setPage(e.target.value)}>{PUBLIC_PATHS.map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
        <label className="field"><span>Source (for example instagram, whatsapp, flyer)</span><input value={src} onChange={(e) => setSrc(e.target.value)} maxLength={30} /></label>
        <label className="field"><span>Campaign name (optional)</span><input value={camp} onChange={(e) => setCamp(e.target.value)} maxLength={40} /></label>
      </div>
      <p className="small" style={{ wordBreak: "break-all" }}><b>{link}</b></p>
      <button className="pill sm" type="button" onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* the link is shown above to copy by hand */ } }}>{copied ? "Copied" : "Copy link"}</button>

      <h3 className="serif">System health</h3>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, margin: "8px 0" }}>
        <Card label="Emails waiting to send" value={n(h.emailWaiting)} note={h.emailWaiting ? `oldest ${n(h.oldestWaitingMinutes)} min` : "none waiting"} />
        <Card label="Emails that gave up" value={n(h.emailFailed)} note={h.emailFailed ? "needs attention" : "none"} />
        <Card label="Emails saved, not sent" value={n(h.emailNotConfigured)} note={h.emailNotConfigured ? "email service not set up" : "none"} />
        <Card label="Visits skipped under load" value={n(h.analyticsDropped)} note="this server, since it started" />
      </div>
      <p className="small">If the waiting number keeps growing, emails are not leaving: check the email service settings and that the scheduled job in the hosting dashboard is running.</p>
    </section>
  );
}
