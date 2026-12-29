// node src/run.mjs <batch.enc> <result.enc>
// Reads an encrypted list of addresses, checks them, writes encrypted results. Prints counts only, never an address.
import { readFileSync, writeFileSync } from 'node:fs';
import { makeBulk } from './bulk.mjs';
import { seal, open } from './crypt.mjs';
const [inFile, outFile] = process.argv.slice(2);
const from = process.env.PROBE_FROM; if (!from) throw new Error('PROBE_FROM missing');
const SH = Number(process.env.SHARD ?? 0), N = Number(process.env.SHARDS ?? 1);
const hash = d => { let x = 0; for (const c of d) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
const emails = open(readFileSync(inFile, 'utf8')).map(e => String(e).trim().toLowerCase()).filter(e => hash(e.split('@')[1] ?? '') % N === SH);
const bulk = makeBulk({ from, maxPar: process.env.MAX_PAR ?? 30, startPar: process.env.START_PAR ?? 10, maxMinutes: process.env.MAX_MINUTES ?? 15 });
bulk.add(emails);
const res = {}, t0 = Date.now();
await bulk.run((e, r) => { res[e] = r; });
for (const e of emails) if (!(e in res)) res[e] = 'skipped'; // not reached in time: the engine sends it again later
writeFileSync(outFile, seal(res));
const n = r => Object.values(res).filter(x => x === r).length, min = (Date.now() - t0) / 60000;
console.log(`shard ${SH + 1}/${N} | checked ${bulk.st.checked} of ${emails.length} | ok ${n('ok')} bad ${n('bad')} unsure ${n("unsure")} skipped ${n("skipped")} | ${min.toFixed(1)} min, ${Math.round(bulk.st.checked / Math.max(min, 0.01))}/min | parallel ${bulk.st.par}, pushback ${bulk.st.pushback}${bulk.st.stopped ? ' | STOPPED: ' + bulk.st.stopped : ''} | left ${bulk.queued()}`);
