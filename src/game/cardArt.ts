import manifest from './cardArtManifest.json';

/** Chemins relatifs à la racine du site (public/), sans slash initial. */
const ART_BY_ID: Record<string, string> = manifest as Record<string, string>;

/** Priorité si plusieurs fichiers existent pour le même id (ex. seiya.png + seiya.jpg). */
const ART_EXT_PRIORITY = ['.png', '.jpg', '.jpeg', '.webp'] as const;

/** Jetons / doubles sans portrait dédié → réutilise l’art d’une autre carte. */
const ART_SOURCE_ID: Record<string, string> = {
  'asterion-double': 'asterion',
  'black-dragon-double': 'black-dragon',
  'saga-illusion': 'saga',
  'saga-double': 'saga',
};

function resolveArtRel(defId: string): string | null {
  const sourceId = ART_SOURCE_ID[defId] ?? defId;
  return ART_BY_ID[sourceId] ?? null;
}

/** `cards/seiya.jpg` → `cards/seiya` */
function artBasePath(rel: string): string {
  return rel.replace(/\.(png|jpe?g|webp)$/i, '');
}

/**
 * URLs à essayer. Si le manifeste indique déjà l’extension, on la sert en premier
 * pour éviter les 404 PNG systématiques.
 */
export function getCardArtCandidates(defId: string): string[] {
  const rel = resolveArtRel(defId);
  if (!rel) return [];
  const base = import.meta.env.BASE_URL;
  const bust = `?v=${encodeURIComponent(__BUILD_STAMP__)}`;
  const hasExt = /\.(png|jpe?g|webp)$/i.test(rel);
  if (hasExt) {
    const basePath = artBasePath(rel);
    const preferred = rel.slice(basePath.length).toLowerCase();
    const rest = ART_EXT_PRIORITY.filter((ext) => ext !== preferred);
    return [`${base}${rel}${bust}`, ...rest.map((ext) => `${base}${basePath}${ext}${bust}`)];
  }
  const basePath = artBasePath(rel);
  return ART_EXT_PRIORITY.map((ext) => `${base}${basePath}${ext}${bust}`);
}

/** Première URL candidate (PNG si présent dans le manifeste / sur le disque). */
export function getCardArtPath(defId: string): string | null {
  return getCardArtCandidates(defId)[0] ?? null;
}

export function hasCardArt(defId: string): boolean {
  return Boolean(resolveArtRel(defId));
}

/** Cadrage portrait par carte (défaut : visage en haut). */
const ART_OBJECT_POSITION: Partial<Record<string, string>> = {
  capella: 'center 38%',
  dante: 'center 35%',
  'grand-pope-ares': 'center 30%',
  guilty: 'center 28%',
  roshi: 'center 42%',
};

export function getCardArtObjectPosition(defId: string): string {
  return ART_OBJECT_POSITION[defId] ?? 'center 20%';
}

export type CardArtFormat = 'png' | 'photo';

/** Format prioritaire (PNG testé en premier par getCardArtCandidates). */
export function getPreferredCardArtFormat(defId: string): CardArtFormat {
  const first = getCardArtCandidates(defId)[0];
  // Ignore query string when detecting format.
  const pathOnly = first?.split('?')[0]?.toLowerCase() ?? '';
  return pathOnly.endsWith('.png') ? 'png' : 'photo';
}
