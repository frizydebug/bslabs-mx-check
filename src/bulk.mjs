// Bulk mailbox checker (owner, 29 Dec: "checking the maximum allowed number of emails at once").
// Many receiving mail servers in parallel, each with its own gap; several addresses of one domain share one connection.
// Adaptive: concurrency rises while servers answer cleanly and halves when refusals/"try later" climb. No email is sent.
// Same code runs in the Fly.io probe server and as a one-shot CLI (GitHub Actions from 1 Jan).
import dns from 'node:dns/promises';
import { probeDomain } from './probe-core.mjs';

export function makeBulk(opts = {}) {
  const o = { from: opts.from, minPar: 4, maxPar: Number(opts.maxPar ?? 40), startPar: Number(opts.startPar ?? 10),
    mxGapMs: Number(opts.mxGapMs ?? 5000), perSession: Number(opts.perSession ?? 10), perDomainDay: Number(opts.perDomainDay ?? 50), deadline: Date.now() + Number(opts.maxMinutes ?? 1e9) * 60000 };
  const domains = new Map();      // domain -> emails waiting
  const mxOf = new Map();         // domain -> mx host ('' = none)
  const mxNext = new Map();       // pool -> earliest next session time
  const poolBusy = new Map();     // pool -> sessions open now
  const poolCap = new Map();      // pool -> current allowed concurrency (halves on pushback)
  // Big providers take many connections; each still backs off by itself when it pushes back.
  const BIG = [[/\.google(mail)?\.com$|^aspmx|googlemail/, 'google', 6, 1000], [/mail\.protection\.outlook\.com$/, 'microsoft', 8, 500],
               [/hostinger\.com$/, 'hostinger', 3, 2000], [/titan\.email$/, 'titan', 3, 2000], [/zoho\./, 'zoho', 3, 2000], [/secureserver\.net$/, 'godaddy', 3, 2000]];
  const poolOf = h => { for (const [re, name, cap, gap] of BIG) if (re.test(h)) return { pool: name, cap, gap }; return { pool: h, cap: 1, gap: o.mxGapMs }; };
  const mxBackoff = new Map();    // mx host -> current gap (grows on pushback)
  const perDay = new Map(); let day = '';
  const window = [];              // last sessions: 1 = pushed back, 0 = clean
  const st = { par: o.startPar, running: 0, sessions: 0, checked: 0, pushback: 0, stopped: '' };
  const add = emails => { let n = 0; for (const e of emails) { const d = e.split('@')[1]; if (!d) continue; const q = domains.get(d) ?? []; if (!q.includes(e)) { q.push(e); n++; } domains.set(d, q); } return n; };
  const queued = () => { let n = 0; for (const q of domains.values()) n += q.length; return n; };
  async function mx(d) { if (!mxOf.has(d)) { try { mxOf.set(d, ((await dns.resolveMx(d)).sort((a, b) => a.priority - b.priority)[0]?.exchange ?? '').toLowerCase()); } catch { mxOf.set(d, ''); } } return mxOf.get(d); }
  function adapt() {
    if (window.length < 20) return;
    const rate = window.reduce((a, b) => a + b, 0) / window.length;
    if (rate >= 0.3) { st.par = Math.max(o.minPar, Math.floor(st.par / 2)); window.length = 0; }
    else if (rate < 0.1 && st.par < o.maxPar) { st.par = Math.min(o.maxPar, st.par + 2); window.length = 0; }
    if (st.sessions >= 60 && rate >= 0.75) st.stopped = 'most servers refusing: probe IP may be blocked';
  }
  // pick a domain whose mail server is free now
  async function pick() {
    const today = new Date().toISOString().slice(0, 10); if (today !== day) { day = today; perDay.clear(); }
    const now = Date.now();
    for (const [d, q] of domains) {
      if (!q.length) { domains.delete(d); continue; }
      if ((perDay.get(d) ?? 0) >= o.perDomainDay) continue;
      const h = await mx(d);
      const P = h ? poolOf(h) : null;
      if (P) { if (!poolCap.has(P.pool)) poolCap.set(P.pool, P.cap); if ((poolBusy.get(P.pool) ?? 0) >= poolCap.get(P.pool) || (mxNext.get(P.pool) ?? 0) > now) continue; }
      const room = o.perDomainDay - (perDay.get(d) ?? 0);
      const batch = q.splice(0, Math.min(o.perSession, room)); if (!q.length) domains.delete(d);
      perDay.set(d, (perDay.get(d) ?? 0) + batch.length);
      if (P) { mxNext.set(P.pool, now + (mxBackoff.get(P.pool) ?? P.gap)); poolBusy.set(P.pool, (poolBusy.get(P.pool) ?? 0) + 1); }
      return { d, h, P, batch };
    }
    return null;
  }
  async function exec(job, onResult) {
    st.running++; st.sessions++;
    let res = {}; try { res = await probeDomain(job.d, job.batch, o.from); } catch {}
    st.running--;
    const P = job.P; if (P) poolBusy.set(P.pool, (poolBusy.get(P.pool) ?? 1) - 1);
    const allUnsure = !!P && job.batch.every(e => (res[e] ?? 'unsure') === 'unsure');
    window.push(allUnsure ? 1 : 0); if (window.length > 40) window.shift();
    if (allUnsure) { st.pushback++; poolCap.set(P.pool, Math.max(1, Math.floor((poolCap.get(P.pool) ?? 1) / 2))); mxBackoff.set(P.pool, Math.min(10 * 60_000, (mxBackoff.get(P.pool) ?? P.gap) * 3)); }
    else if (P) { mxBackoff.delete(P.pool); if ((poolCap.get(P.pool) ?? 1) < P.cap) poolCap.set(P.pool, (poolCap.get(P.pool) ?? 1) + 1); }
    for (const e of job.batch) { st.checked++; onResult(e, res[e] ?? 'unsure'); }
    adapt();
  }
  // run until nothing more can be checked today (CLI) or forever (server)
  async function run(onResult, { forever = false } = {}) {
    const active = new Set();
    for (;;) {
      if (!forever && !st.stopped && Date.now() > o.deadline) st.stopped = 'time limit: rest left unsure';
      if (!st.stopped) while (active.size < st.par) { const job = await pick(); if (!job) break; const p = exec(job, onResult).finally(() => active.delete(p)); active.add(p); }
      if (!forever && !active.size) {
        if (st.stopped || !queued()) return;
        const waiting = [...domains.keys()].filter(d => (perDay.get(d) ?? 0) < o.perDomainDay);
        if (!waiting.length) return; // only domains at today's cap are left
      }
      await new Promise(r => setTimeout(r, active.size ? 200 : 1000));
    }
  }
  return { add, run, queued, st, stop: why => { st.stopped = why; }, resume: () => { st.stopped = ''; window.length = 0; } };
}
