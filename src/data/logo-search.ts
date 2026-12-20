/**
 * Logos d'après le nom de l'enseigne. Wikidata donne le logo (P154), copiable
 * depuis Wikimedia Commons, ou à défaut le site officiel (P856), dont l'icône
 * ne peut être qu'affichée. Seul le nom saisi est envoyé.
 */
export interface Candidate {
  name: string;
  /** Pour distinguer les homonymes. */
  detail: string;
  /** Adresses à essayer dans l'ordre. */
  urls: string[];
}

interface Claim { rank?: string; qualifiers?: Record<string, unknown>; mainsnak?: { datavalue?: { value?: unknown } } }
interface Entity { labels?: Texts; descriptions?: Texts; claims?: Record<string, Claim[]> }
type Texts = Record<string, { value: string }>;
export interface Hit { id: string; label?: string; match?: { text?: string } }
export interface Found { name: string; detail: string; file?: string; host?: string }

const MAX = 4;
const simple = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, ' et ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Valeurs en vigueur : ni périmées, ni datées d'une fin (P582). */
function values(e: Entity, property: string): string[] {
  const claims = (e.claims?.[property] ?? []).filter((c) => c.rank !== 'deprecated' && !c.qualifiers?.P582);
  return [...claims.filter((c) => c.rank === 'preferred'), ...claims.filter((c) => c.rank !== 'preferred')]
    .map((c) => c.mainsnak?.datavalue?.value).filter((v) => typeof v === 'string');
}

/** Garde les entités qui portent vraiment ce nom, logos d'abord à ressemblance égale. */
export function choose(query: string, hits: Hit[], entities: Record<string, Entity>): Found[] {
  const q = simple(query);
  const scored = hits.flatMap((h) => {
    const e = entities[h.id];
    const names = [h.label, h.match?.text].map((s) => simple(s ?? ''));
    const exact = names.includes(q);
    if (!q || !e || (!exact && !names.some((n) => n.startsWith(`${q} `)))) return [];
    const file = values(e, 'P154')[0];
    let host: string | undefined;
    try {
      host = new URL(values(e, 'P856')[0] ?? '').hostname;
    } catch { /* pas de site connu */ }
    if (!file && !host) return [];
    const text = (t?: Texts) => t?.fr?.value ?? t?.en?.value ?? '';
    return [{ score: (exact ? 2 : 0) + (file ? 1 : 0), found: { name: text(e.labels) || h.label || query, detail: text(e.descriptions), file, host } }];
  });
  return scored.sort((a, b) => b.score - a.score).slice(0, MAX).map((s) => s.found);
}

async function api<T>(site: string, params: Record<string, string>, signal: AbortSignal): Promise<T> {
  const query = new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params });
  const res = await fetch(`https://${site}/w/api.php?${query}`, { credentials: 'omit', referrerPolicy: 'no-referrer', signal });
  const doc = res.ok ? ((await res.json()) as T & { error?: unknown }) : undefined;
  if (!doc || doc.error) throw new Error('Recherche de logos indisponible pour le moment');
  return doc;
}

export async function searchLogos(name: string, signal: AbortSignal): Promise<Candidate[]> {
  const { search } = await api<{ search?: Hit[] }>('www.wikidata.org',
    { action: 'wbsearchentities', search: name, language: 'fr', uselang: 'fr', type: 'item', limit: '10' }, signal);
  if (!search?.length) return [];
  const { entities } = await api<{ entities?: Record<string, Entity> }>('www.wikidata.org',
    { action: 'wbgetentities', ids: search.map((h) => h.id).join('|'), props: 'claims|labels|descriptions', languages: 'fr|en' }, signal);
  const found = choose(name, search, entities ?? {});
  const files = found.flatMap((f) => f.file ?? []);
  const thumbs = new Map<string, string>();
  if (files.length) {
    // L'adresse directe : la redirection de Special:FilePath interdit la copie depuis un navigateur.
    const { query } = await api<{ query?: { pages?: { title: string; imageinfo?: { thumburl?: string }[] }[] } }>('commons.wikimedia.org',
      { action: 'query', titles: files.map((f) => `File:${f}`).join('|'), prop: 'imageinfo', iiprop: 'url', iiurlwidth: '250' }, signal);
    for (const p of query?.pages ?? []) {
      const url = p.imageinfo?.[0]?.thumburl?.replace(/\?.*$/, '');
      if (url) thumbs.set(p.title.replace(/^[^:]+:/, '').replace(/_/g, ' '), url);
    }
  }
  return found.flatMap(({ name: n, detail, file, host }) => {
    const thumb = file && thumbs.get(file.replace(/_/g, ' '));
    const urls = [
      ...(thumb ? [thumb] : []),
      ...(host ? [`https://${host}/apple-touch-icon.png`, `https://icons.duckduckgo.com/ip3/${host}.ico`] : []),
    ];
    return urls.length ? [{ name: n, detail, urls }] : [];
  });
}
