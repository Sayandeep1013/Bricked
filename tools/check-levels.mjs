// Level checker report: `npm run check:levels` (add an id, e.g. `-- L09`, for every rule on one level).
// Runs the game's own TypeScript in plain Node (22.18+), so there is no build and nothing to install.
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('.') && ctx.parentURL) {
      const base = new URL(spec, ctx.parentURL).href;
      for (const url of [base, `${base}.ts`, `${base}/index.ts`]) {
        if (/\.(ts|mjs|json)$/.test(url) && existsSync(fileURLToPath(url))) return { url, shortCircuit: true };
      }
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith('.json')) return next(url, ctx);
    return { format: 'module', shortCircuit: true, source: `export default ${readFileSync(fileURLToPath(url), 'utf8')}` };
  },
});

const { checkChapter } = await import('../src/core/quality.ts');
const all = await import('../levels/index.ts');
const chapters = all.CHAPTERS ?? [{ name: 'Mustard', levels: all.LEVELS }];
const only = process.argv[2]?.toUpperCase();
const line = (f) => `      ${f.pass ? 'ok  ' : 'FAIL'} ${f.rule.padEnd(4)}${f.title}: ${f.detail}`;

const seen = new Set();
let bad = 0;
chapters.forEach((c, i) => {
  if (!c.levels.length) return;
  const r = checkChapter(c.name, c.levels, { seen, onRamp: i === 0 ? 3 : 0 });
  console.log(`\n${c.name}`);
  for (const l of r.levels) {
    l.metrics?.elements.forEach((e) => seen.add(e));
    if (!l.pass) bad++;
    if (only && l.id !== only) continue;
    const m = l.metrics;
    const facts = m ? `par ${String(m.par).padStart(2)}  ways ${m.shortest}  luck ${(m.luck * 100).toFixed(1).padStart(5)}%  dead ${String(Math.round(m.deadShare * 100)).padStart(2)}%  choices ${String(m.decisions).padStart(2)}  run ${m.longestRun}  tile ${m.tilePx}px  difficulty ${m.difficulty}` : '';
    console.log(`  ${l.pass ? 'PASS' : 'FAIL'}  ${l.id}  ${l.name.padEnd(20)} ${facts}`);
    for (const f of l.findings) if (only || !f.pass) console.log(line(f));
  }
  if (!only) for (const f of r.findings) { if (!f.pass) bad++; console.log(line(f)); }
});
console.log(bad ? `\n${bad} problem(s)` : '\nEvery level passes every rule.');
process.exitCode = bad ? 1 : 0;
