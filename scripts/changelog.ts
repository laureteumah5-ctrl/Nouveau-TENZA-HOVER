// CHANGELOG.md, written from the game's own list (src/data/changelog.ts):
// npx tsx scripts/changelog.ts
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHANGELOG } from '../src/data/changelog';

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../CHANGELOG.md');
const LABEL = { new: 'Nouveau', better: 'Amélioré', fix: 'Corrigé' } as const;
export const changelogMd = () => `# TENZA HOVER — journal des mises à jour\n\nÉcrit par \`npx tsx scripts/changelog.ts\` à partir de \`src/data/changelog.ts\` : ne pas modifier à la main.\n\n${CHANGELOG.map((r) => `## ${r.version} — ${r.date}\n\n${r.changes.map((c) => `- **${LABEL[c.kind]}** : ${c.fr}`).join('\n')}\n`).join('\n')}`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.writeFileSync(FILE, changelogMd());
  console.log(`${CHANGELOG.length} versions → CHANGELOG.md`);
}
