/**
 * Regénère cardArtManifest.json à partir des fichiers dans public/cards/
 * Usage: node scripts/sync-card-art-manifest.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const outDir = path.join(root, 'public', 'cards');
const manifestPath = path.join(root, 'src', 'game', 'cardArtManifest.json');

const ART_FILE = /^([a-z0-9-]+)\.(png|jpe?g|webp)$/i;
const EXT_PRIORITY = ['.png', '.jpg', '.jpeg', '.webp'];

export function buildManifestFromDisk() {
  const filesById = new Map();
  for (const file of fs.readdirSync(outDir)) {
    const m = file.match(ART_FILE);
    if (!m) continue;
    const id = m[1];
    const ext = `.${m[2].toLowerCase()}`;
    const list = filesById.get(id) ?? [];
    list.push(ext === '.jpeg' ? '.jpg' : ext);
    filesById.set(id, list);
  }
  const manifest = {};
  for (const id of [...filesById.keys()].sort()) {
    const exts = filesById.get(id);
    const preferred =
      EXT_PRIORITY.find((ext) => exts.includes(ext)) ?? exts[0] ?? '';
    manifest[id] = preferred ? `cards/${id}${preferred}` : `cards/${id}`;
  }
  return manifest;
}

function main() {
  if (!fs.existsSync(outDir)) {
    console.error(`Dossier introuvable: ${outDir}`);
    process.exit(1);
  }
  const manifest = buildManifestFromDisk();
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Manifest: ${manifestPath} (${Object.keys(manifest).length} cartes)`);
}

main();
