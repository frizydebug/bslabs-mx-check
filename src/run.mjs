// node src/run.mjs <batch.enc> <result.enc>
// Reads an encrypted list of addresses, checks them, writes encrypted results. Prints counts only, never an address.
import { readFileSync, writeFileSync } from 'node:fs';
import { makeBulk } from './bulk.mjs';
import { seal, open } from './crypt.mjs';
const [inFile, outFile] = process.argv.slice(2);
const from = process.env.PROBE_FROM; if (!from) throw new Error('PROBE_FROM missing');
const emails = open(readFileSync(inFile, 'utf8')).map(e => String(e).trim().toLowerCase());
const bulk = makeBulk({ from, maxPar: process.env.MAX_PAR ?? 30, startPar: process.env.START_PAR ?? 10 });
bulk.add(emails);
const res = {}, t0 = Date.now();
await bulk.run((e, r) => { res[e] = r; });
writeFileSync(outFile, seal(res));
const n = r => Object.values(res).filter(x => x === r).length, min = (Date.now() - t0) / 60000;
console.log(`checked ${bulk.st.checked} of ${emails.length} | ok ${n('ok')} bad ${n('bad')} unsure ${n('unsure')} | ${min.toFixed(1)} min, ${Math.round(bulk.st.checked / Math.max(min, 0.01))}/min | parallel ${bulk.st.par}, pushback ${bulk.st.pushback}${bulk.st.stopped ? ' | STOPPED: ' + bulk.st.stopped : ''} | left ${bulk.queued()}`);
