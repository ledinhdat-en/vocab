import type { CommunityPack, CommunityPackItemSnapshot } from '@/core/domain/collection';
import type { VocabularyItem } from '@/core/domain/vocabulary';
import type { AppLanguage } from '@/core/i18n/translations';
import { canonicalSpellingKey, normalizeAnswer } from '@/core/utils/normalize';

const SERIES_ID_RE = /^pack_(lf\d*)_(.+)$/i;
const COMBINED_SUFFIX_RE = /^all(?:_\d+)?$/i;
const NUMBERED_SUFFIX_RE = /^(\d+)_/;

interface SeriesMeta {
  title: Record<AppLanguage, string>;
  description: Record<AppLanguage, string>;
}

const KNOWN_SERIES_META: Record<string, SeriesMeta> = {
  lf4: {
    title: {
      vi: 'Từ Vựng Học Thuật IELTS (Band 6.5 → 8.5)',
      en: 'IELTS Academic Vocabulary (Band 6.5 → 8.5)',
    },
    description: {
      vi: 'Từ vựng học thuật thực dụng cho Reading, Listening Part 3–4, Writing Task 2 và Speaking Part 3.',
      en: 'High-utility academic vocabulary for Reading, Listening Parts 3–4, Writing Task 2, and Speaking Part 3.',
    },
  },
  lf3: {
    title: {
      vi: 'Danh Từ Cụ Thể — Đồ Vật, Cơ Thể & Sinh Vật',
      en: 'Concrete Nouns — Objects, Body & Living Things',
    },
    description: {
      vi: 'Đồ dùng & công cụ đời thường, bộ phận cơ thể người và thế giới sinh vật ít cơ bản.',
      en: 'Everyday objects and tools, human anatomy, and less common animals, plants, and microbes.',
    },
  },
  lf2: {
    title: {
      vi: 'Phrasal Verbs, Collocations, Thành Ngữ & Từ Đánh Lừa',
      en: 'Phrasal Verbs, Collocations, Idioms & Deceptive Words',
    },
    description: {
      vi: 'Cụm động từ đa nghĩa, collocations viết luận/báo chí, thành ngữ ngắn và từ đơn dễ dịch sai.',
      en: 'Polysemous phrasal verbs, academic/news collocations, short idioms, and deceptive words.',
    },
  },
  lf: {
    title: {
      vi: 'Từ Vựng Nền Tảng Đời Thực & Nghĩa Học Thuật',
      en: 'Practical Core & Academic Secondary Meanings',
    },
    description: {
      vi: 'Địa hình, thời tiết, sinh thái, kiến trúc, dụng cụ, động từ/tính từ vật lý và nghĩa phụ học thuật.',
      en: 'Landforms, weather, flora/fauna, architecture, tools, physical verbs/adjectives, and secondary senses.',
    },
  },
};

export interface CommunitySeries {
  kind: 'series';
  id: string;
  seriesKey: string;
  title: string;
  description: string;
  author_label: string;
  source: string;
  published_at: string;
  sections: CommunityPack[];
  allItems: CommunityPackItemSnapshot[];
  totalCount: number;
  allLoaded: boolean;
}

export function getPackItemCount(pack: CommunityPack): number {
  if (pack.items.length > 0) return pack.items.length;
  return typeof pack.item_count === 'number' ? pack.item_count : 0;
}

export interface CommunityPackEntry {
  kind: 'pack';
  id: string;
  pack: CommunityPack;
  published_at: string;
}

export type CommunityCatalogEntry = CommunitySeries | CommunityPackEntry;

export interface ExistingTermIndex {
  raw: Set<string>;
  norm: Set<string>;
  canon: Set<string>;
}

export function parseLexiFlowSeriesPack(id: string): { seriesKey: string; suffix: string } | null {
  const match = SERIES_ID_RE.exec(id);
  if (!match) return null;
  return { seriesKey: match[1]!.toLowerCase(), suffix: match[2]! };
}

export function isCombinedPackSuffix(suffix: string): boolean {
  return COMBINED_SUFFIX_RE.test(suffix);
}

export function extractSectionOrder(id: string): number {
  const parsed = parseLexiFlowSeriesPack(id);
  if (!parsed) return 999;
  const numMatch = NUMBERED_SUFFIX_RE.exec(parsed.suffix);
  return numMatch ? Number(numMatch[1]) : 999;
}

/**
 * Returns IDs of redundant `pack_lf*_all_*` rows that already have sibling category packs
 * in the same LexiFlow series, allowing the client to skip downloading duplicate snapshots.
 */
export function findRedundantCombinedPackIds(
  packs: { id: string; author_label?: string }[]
): Set<string> {
  const hasCategoryPack = new Set<string>();
  const combinedCandidates: { id: string; seriesKey: string }[] = [];

  for (const pack of packs) {
    if (pack.author_label !== 'LexiFlow') continue;
    const parsed = parseLexiFlowSeriesPack(pack.id);
    if (!parsed) continue;
    if (isCombinedPackSuffix(parsed.suffix)) {
      combinedCandidates.push({ id: pack.id, seriesKey: parsed.seriesKey });
    } else {
      hasCategoryPack.add(parsed.seriesKey);
    }
  }

  const redundant = new Set<string>();
  for (const cand of combinedCandidates) {
    if (hasCategoryPack.has(cand.seriesKey)) {
      redundant.add(cand.id);
    }
  }
  return redundant;
}

export function groupCommunityPacks(
  packs: CommunityPack[],
  lang: AppLanguage = 'vi'
): CommunityCatalogEntry[] {
  const buckets = new Map<string, { categories: CommunityPack[]; combined: CommunityPack[] }>();
  const entries: CommunityCatalogEntry[] = [];

  for (const pack of packs) {
    const parsed = pack.author_label === 'LexiFlow' ? parseLexiFlowSeriesPack(pack.id) : null;
    if (!parsed) {
      entries.push({
        kind: 'pack',
        id: pack.id,
        pack,
        published_at: pack.published_at,
      });
      continue;
    }

    const bucket = buckets.get(parsed.seriesKey) || { categories: [], combined: [] };
    if (isCombinedPackSuffix(parsed.suffix)) {
      bucket.combined.push(pack);
    } else {
      bucket.categories.push(pack);
    }
    buckets.set(parsed.seriesKey, bucket);
  }

  for (const [seriesKey, bucket] of buckets.entries()) {
    const sections = (bucket.categories.length > 0 ? bucket.categories : bucket.combined)
      .slice()
      .sort((a, b) => {
        const orderDiff = extractSectionOrder(a.id) - extractSectionOrder(b.id);
        if (orderDiff !== 0) return orderDiff;
        const timeDiff = b.published_at.localeCompare(a.published_at);
        if (timeDiff !== 0) return timeDiff;
        return a.title.localeCompare(b.title);
      });

    if (sections.length === 0) continue;

    // Deduplicate combined list across loaded sections while preserving reading order
    const seen = new Set<string>();
    const allItems: CommunityPackItemSnapshot[] = [];
    let allLoaded = true;
    let sumCount = 0;

    for (const section of sections) {
      sumCount += getPackItemCount(section);
      if (section.items_loaded === false) {
        allLoaded = false;
        continue;
      }
      for (const snap of section.items) {
        const key = normalizeAnswer(snap.term);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        allItems.push(snap);
      }
    }

    const totalCount = allLoaded ? allItems.length : sumCount;

    const latestPublished = [...bucket.categories, ...bucket.combined].reduce(
      (max, p) => (p.published_at > max ? p.published_at : max),
      sections[0]!.published_at
    );

    const meta = KNOWN_SERIES_META[seriesKey];
    const fallbackTitle =
      bucket.combined[0]?.title || `LexiFlow Series (${seriesKey.toUpperCase()})`;
    const fallbackDesc = bucket.combined[0]?.description || '';

    entries.push({
      kind: 'series',
      id: `series_${seriesKey}`,
      seriesKey,
      title: meta ? meta.title[lang] : fallbackTitle,
      description: meta ? meta.description[lang] : fallbackDesc,
      author_label: 'LexiFlow',
      source: lang === 'en' ? 'Curated by LexiFlow' : 'Tuyển chọn bởi LexiFlow',
      published_at: latestPublished,
      sections,
      allItems,
      totalCount,
      allLoaded,
    });
  }

  return entries.sort((a, b) => b.published_at.localeCompare(a.published_at));
}

export function buildExistingTermIndex(existingItems: VocabularyItem[]): ExistingTermIndex {
  const raw = new Set<string>();
  const norm = new Set<string>();
  const canon = new Set<string>();

  for (const item of existingItems) {
    if (item.deleted_at) continue;
    const trimmed = item.term.trim();
    if (trimmed) raw.add(trimmed);
    const n = item.normalized_term || normalizeAnswer(item.term);
    if (n) norm.add(n);
    const c = canonicalSpellingKey(item.term);
    if (c) canon.add(c);
  }

  return { raw, norm, canon };
}

function isSnapshotOwned(snap: CommunityPackItemSnapshot, index: ExistingTermIndex): boolean {
  const trimmed = snap.term.trim();
  if (trimmed && index.raw.has(trimmed)) return true;
  const n = normalizeAnswer(snap.term);
  if (n && index.norm.has(n)) return true;
  const c = canonicalSpellingKey(snap.term);
  if (c && index.canon.has(c)) return true;
  return false;
}

export function countOwnedSnapshots(
  snapshots: CommunityPackItemSnapshot[],
  index: ExistingTermIndex
): { owned: number; fresh: number; total: number } {
  let owned = 0;
  for (const snap of snapshots) {
    if (isSnapshotOwned(snap, index)) owned += 1;
  }
  return { owned, fresh: snapshots.length - owned, total: snapshots.length };
}

export function filterNewSnapshots(
  snapshots: CommunityPackItemSnapshot[],
  index: ExistingTermIndex
): { fresh: CommunityPackItemSnapshot[]; skipped: number } {
  const fresh: CommunityPackItemSnapshot[] = [];
  const batchNorm = new Set<string>();
  const batchCanon = new Set<string>();
  let skipped = 0;

  for (const snap of snapshots) {
    const n = normalizeAnswer(snap.term);
    const c = canonicalSpellingKey(snap.term);
    if (isSnapshotOwned(snap, index) || (n && batchNorm.has(n)) || (c && batchCanon.has(c))) {
      skipped += 1;
      continue;
    }
    if (n) batchNorm.add(n);
    if (c) batchCanon.add(c);
    fresh.push(snap);
  }

  return { fresh, skipped };
}
