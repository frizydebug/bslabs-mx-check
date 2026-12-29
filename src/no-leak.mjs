// Pipe a step's output through this. Any line that looks like it holds an email address is blanked and the run fails.
import readline from 'node:readline';
const re = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
let leaked = 0;
for await (const ln of readline.createInterface({ input: process.stdin })) { if (re.test(ln)) { leaked++; console.log('[line hidden: looked like an email address]'); } else console.log(ln); }
if (leaked) { console.log(`::error::${leaked} line(s) looked like email addresses and were hidden. Failing the run.`); process.exit(1); }
