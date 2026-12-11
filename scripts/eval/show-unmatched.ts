import { readFileSync } from 'node:fs';
import { checkCommentary } from '../../src/finance/commentaryCheck';
const [a, p] = process.argv.slice(2);
const r = checkCommentary(readFileSync(a, 'utf8'), readFileSync(p, 'utf8'));
for (const u of r.unmatched) console.log('-', u.text, '|', u.context);
