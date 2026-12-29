// Mailbox check core: asks the receiving mail server whether an address exists and stops before DATA, so nothing is sent.
import net from 'node:net';
import dns from 'node:dns/promises';
import crypto from 'node:crypto';

export function classify(code, catchAll) {
  if (code >= 200 && code < 300) return catchAll ? 'unsure' : 'ok';
  if (code === 550 || code === 551 || code === 553 || code === 511) return 'bad';
  return 'unsure'; // 4xx, 5xx policy blocks (spam lists, greylisting) say nothing about the mailbox
}

function session(host, steps, ms = 15000) {
  return new Promise(resolve => {
    const out = [];
    const sock = net.connect(25, host);
    let buf = '', i = -1, done = false;
    const finish = () => { if (!done) { done = true; try { sock.destroy(); } catch {} resolve(out); } };
    const t = setTimeout(finish, ms);
    sock.setEncoding('utf8');
    sock.on('error', finish); sock.on('close', finish);
    sock.on('data', d => {
      buf += d;
      const lines = buf.split('\r\n');
      buf = lines.pop();
      for (const ln of lines) {
        if (/^\d{3}-/.test(ln)) continue; // continuation line
        const code = Number(ln.slice(0, 3));
        if (i >= 0) out.push(code);
        i++;
        if (i >= steps.length) { sock.write('QUIT\r\n'); clearTimeout(t); setTimeout(finish, 200); return; }
        sock.write(steps[i] + '\r\n');
      }
    });
  });
}

export async function probeDomain(domain, emails, from) {
  let mx;
  try { mx = (await dns.resolveMx(domain)).sort((a, b) => a.priority - b.priority)[0]?.exchange; } catch {}
  const res = {};
  if (!mx) { for (const e of emails) res[e] = 'bad'; return res; }
  const rand = `zz${crypto.randomBytes(6).toString('hex')}@${domain}`;
  const targets = [rand, ...emails];
  const helo = from.split('@')[1];
  const steps = [`EHLO ${helo}`, `MAIL FROM:<${from}>`, ...targets.map(t => `RCPT TO:<${t}>`)];
  const codes = await session(mx, steps);
  // codes: [ehlo, mailfrom, rcpt...]
  if (codes.length < 3 || codes[0] >= 400 || codes[1] >= 300) { for (const e of emails) res[e] = 'unsure'; return res; }
  const catchAll = codes[2] >= 200 && codes[2] < 300;
  emails.forEach((e, k) => { const c = codes[3 + k]; res[e] = c === undefined ? 'unsure' : classify(c, catchAll); });
  return res;
}
