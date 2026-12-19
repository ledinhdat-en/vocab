import type { VocabularySet } from '@/core/domain/collection';
import type { UserProgress } from '@/core/domain/progress';
import type { VocabularyItem } from '@/core/domain/vocabulary';

export type CefrLevel = 'B1' | 'B2' | 'C1' | 'C2';

export type TopicId =
  | 'environment'
  | 'technology'
  | 'society'
  | 'economy'
  | 'education'
  | 'health'
  | 'culture'
  | 'academic';

export const CEFR_LEVELS: readonly CefrLevel[] = ['B1', 'B2', 'C1', 'C2'];

export const TOPIC_IDS: readonly TopicId[] = [
  'environment',
  'technology',
  'society',
  'economy',
  'education',
  'health',
  'culture',
  'academic',
];

export interface SmartGroup {
  id: string; // e.g. 'cefr:B2', 'topic:environment', 'type:phrases'
  kind: 'cefr' | 'topic' | 'type';
  key: string;
  itemIds: Set<string>;
  count: number;
  knownCount: number;
  cefrBreakdown: Partial<Record<CefrLevel, number>>;
}

export interface SmartGroupsResult {
  cefr: SmartGroup[];
  topics: SmartGroup[];
  phrases: SmartGroup | null;
}

const TOPIC_KEYWORDS: Record<Exclude<TopicId, 'academic'>, string[]> = {
  environment: [
    'environment', 'environmental', 'climate', 'emission', 'pollution', 'pollute', 'carbon',
    'ecosystem', 'sustainable', 'sustainability', 'renewable', 'wildlife', 'biodiversity',
    'deforestation', 'drought', 'flood', 'recycling', 'waste', 'energy', 'conservation',
    'môi trường', 'khí hậu', 'sinh thái', 'ô nhiễm', 'bền vững', 'năng lượng', 'khí thải', 'thiên nhiên', 'tài nguyên',
  ],
  technology: [
    'technology', 'technological', 'digital', 'computer', 'software', 'internet', 'algorithm',
    'data', 'cyber', 'ai', 'artificial intelligence', 'automation', 'robot', 'science',
    'scientific', 'research', 'experiment', 'innovation', 'device', 'network', 'engineering',
    'công nghệ', 'khoa học', 'kỹ thuật', 'dữ liệu', 'trí tuệ nhân tạo', 'tự động', 'phần mềm', 'nghiên cứu', 'sáng tạo',
  ],
  society: [
    'society', 'social', 'government', 'policy', 'politics', 'political', 'war', 'conflict',
    'military', 'peace', 'law', 'legal', 'justice', 'crime', 'rights', 'human rights', 'public',
    'community', 'citizen', 'migration', 'refugee', 'poverty', 'inequality', 'crisis', 'democracy',
    'xã hội', 'chính trị', 'chính phủ', 'pháp luật', 'luật', 'chiến tranh', 'xung đột', 'cộng đồng', 'nhân quyền', 'bất bình đẳng', 'chính sách', 'tị nạn',
  ],
  economy: [
    'economy', 'economic', 'finance', 'financial', 'market', 'trade', 'business', 'corporate',
    'company', 'industry', 'industrial', 'commerce', 'investment', 'invest', 'profit', 'revenue',
    'inflation', 'budget', 'debt', 'tax', 'salary', 'employment', 'unemployment', 'consumer',
    'kinh tế', 'tài chính', 'thị trường', 'kinh doanh', 'thương mại', 'đầu tư', 'lợi nhuận', 'lạm phát', 'ngân sách', 'doanh nghiệp', 'việc làm',
  ],
  education: [
    'education', 'educational', 'school', 'university', 'college', 'student', 'teacher',
    'curriculum', 'learning', 'study', 'exam', 'literacy', 'scholarship', 'campus', 'degree',
    'pedagogy', 'lecture', 'tuition', 'classroom', 'academic',
    'giáo dục', 'học tập', 'trường học', 'đại học', 'sinh viên', 'giảng dạy', 'chương trình học', 'học bổng', 'học thuật',
  ],
  health: [
    'health', 'healthy', 'medical', 'medicine', 'disease', 'illness', 'mental', 'psychology',
    'psychological', 'therapy', 'stress', 'anxiety', 'nutrition', 'diet', 'vaccine', 'hospital',
    'symptom', 'treatment', 'well-being', 'wellbeing', 'longevity', 'chronic', 'sleep',
    'sức khỏe', 'y tế', 'bệnh', 'tâm lý', 'dinh dưỡng', 'điều trị', 'triệu chứng', 'lo âu', 'căng thẳng', 'thuốc',
  ],
  culture: [
    'culture', 'cultural', 'media', 'art', 'music', 'literature', 'history', 'historical',
    'heritage', 'tradition', 'traditional', 'language', 'journalism', 'news', 'broadcast',
    'film', 'cinema', 'tourism', 'travel', 'religion', 'identity', 'festival', 'custom',
    'văn hóa', 'lịch sử', 'truyền thông', 'báo chí', 'nghệ thuật', 'truyền thống', 'di sản', 'du lịch', 'ngôn ngữ', 'bản sắc',
  ],
};

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Precompile fast matchers: ASCII keywords match with word boundaries, Vietnamese matches substring
const COMPILED_TOPIC_MATCHERS: Record<Exclude<TopicId, 'academic'>, RegExp[]> = Object.fromEntries(
  (Object.entries(TOPIC_KEYWORDS) as [Exclude<TopicId, 'academic'>, string[]][]).map(([topic, words]) => [
    topic,
    words.map((w) => {
      const lower = w.toLowerCase();
      const isAscii = /^[a-z0-9\s-]+$/.test(lower);
      return isAscii ? new RegExp(`\\b${escapeRegex(lower)}\\b`, 'i') : new RegExp(escapeRegex(lower), 'i');
    }),
  ])
) as Record<Exclude<TopicId, 'academic'>, RegExp[]>;

/**
 * Infers a clean CEFR level (B1–C2) from explicit tags first, then difficulty (1–5).
 */
export function inferCefrLevel(item: VocabularyItem): CefrLevel {
  const tags = Array.isArray(item.tags) ? item.tags : [];
  for (const raw of tags) {
    const t = String(raw || '').trim().toUpperCase();
    if (t === 'C2' || t === 'CEFR:C2') return 'C2';
    if (t === 'C1' || t === 'CEFR:C1') return 'C1';
    if (t === 'B2' || t === 'CEFR:B2') return 'B2';
    if (t === 'B1' || t === 'A2' || t === 'A1' || t === 'CEFR:B1') return 'B1';
  }
  const diff = Number(item.difficulty) || 3;
  if (diff <= 2) return 'B1';
  if (diff === 3) return 'B2';
  if (diff === 4) return 'C1';
  return 'C2';
}

/**
 * Infers the single best-matching topic for an item (offline, zero AI cost).
 * Explicit topic tags carry higher weight than incidental keyword hits.
 */
export function inferPrimaryTopic(item: VocabularyItem): TopicId {
  const tagsText = (item.tags || []).join(' ').toLowerCase();
  const explicitMatch = (Object.keys(COMPILED_TOPIC_MATCHERS) as Exclude<TopicId, 'academic'>[]).find((topic) =>
    tagsText.includes(topic)
  );
  if (explicitMatch) return explicitMatch;

  const coreText = [
    item.term,
    item.definition_en,
    (item.meanings_vi || []).join(' '),
    (item.collocations || []).join(' '),
    item.source_title || '',
  ]
    .join(' ')
    .toLowerCase();

  let bestTopic: TopicId = 'academic';
  let bestScore = 0;

  for (const topic of Object.keys(COMPILED_TOPIC_MATCHERS) as Exclude<TopicId, 'academic'>[]) {
    let score = 0;
    for (const re of COMPILED_TOPIC_MATCHERS[topic]) {
      if (re.test(tagsText)) score += 3;
      if (re.test(coreText)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestTopic = topic;
    }
  }

  return bestTopic;
}

export function isPhraseOrIdiom(item: VocabularyItem): boolean {
  return (
    item.item_type === 'phrase' ||
    item.item_type === 'structure' ||
    /idiom|phrasal|phrase|colloc/i.test(item.pos || '') ||
    item.term.trim().includes(' ')
  );
}

/**
 * Checks if a filter identifier is a smart virtual filter (cefr:, topic:, type:).
 */
export function isSmartFilter(filter: string): boolean {
  return filter.startsWith('cefr:') || filter.startsWith('topic:') || filter === 'type:phrases';
}

export function matchesSmartFilter(item: VocabularyItem, filter: string): boolean {
  if (filter.startsWith('cefr:')) {
    return inferCefrLevel(item) === filter.slice(5);
  }
  if (filter.startsWith('topic:')) {
    return inferPrimaryTopic(item) === filter.slice(6);
  }
  if (filter === 'type:phrases') {
    return isPhraseOrIdiom(item);
  }
  return true;
}

export function buildSmartGroups(
  items: VocabularyItem[],
  progressMap: Record<string, UserProgress>
): SmartGroupsResult {
  const cefrBuckets = new Map<CefrLevel, SmartGroup>();
  for (const level of CEFR_LEVELS) {
    cefrBuckets.set(level, {
      id: `cefr:${level}`,
      kind: 'cefr',
      key: level,
      itemIds: new Set(),
      count: 0,
      knownCount: 0,
      cefrBreakdown: { [level]: 0 },
    });
  }

  const topicBuckets = new Map<TopicId, SmartGroup>();
  for (const topic of TOPIC_IDS) {
    topicBuckets.set(topic, {
      id: `topic:${topic}`,
      kind: 'topic',
      key: topic,
      itemIds: new Set(),
      count: 0,
      knownCount: 0,
      cefrBreakdown: {},
    });
  }

  const phraseGroup: SmartGroup = {
    id: 'type:phrases',
    kind: 'type',
    key: 'phrases',
    itemIds: new Set(),
    count: 0,
    knownCount: 0,
    cefrBreakdown: {},
  };

  for (const item of items) {
    if (item.deleted_at) continue;
    const isKnown = progressMap[item.id]?.status === 'known';
    const level = inferCefrLevel(item);
    const topic = inferPrimaryTopic(item);

    const cg = cefrBuckets.get(level)!;
    cg.itemIds.add(item.id);
    cg.count += 1;
    if (isKnown) cg.knownCount += 1;
    cg.cefrBreakdown[level] = (cg.cefrBreakdown[level] || 0) + 1;

    const tg = topicBuckets.get(topic)!;
    tg.itemIds.add(item.id);
    tg.count += 1;
    if (isKnown) tg.knownCount += 1;
    tg.cefrBreakdown[level] = (tg.cefrBreakdown[level] || 0) + 1;

    if (isPhraseOrIdiom(item)) {
      phraseGroup.itemIds.add(item.id);
      phraseGroup.count += 1;
      if (isKnown) phraseGroup.knownCount += 1;
      phraseGroup.cefrBreakdown[level] = (phraseGroup.cefrBreakdown[level] || 0) + 1;
    }
  }

  const topics = Array.from(topicBuckets.values())
    .filter((g) => g.count > 0)
    .sort((a, b) => b.count - a.count);

  const cefr = CEFR_LEVELS.map((lvl) => cefrBuckets.get(lvl)!);

  return {
    cefr,
    topics,
    phrases: phraseGroup.count > 0 ? phraseGroup : null,
  };
}

export function normalizeSetTitle(title: string): string {
  return String(title || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Finds groups of collections that share the same normalized title (e.g. multiple "IELTS Reading Extracted").
 */
export function findDuplicateSetGroups(sets: VocabularySet[]): VocabularySet[][] {
  const map = new Map<string, VocabularySet[]>();
  for (const s of sets) {
    if (s.deleted_at) continue;
    const key = normalizeSetTitle(s.title);
    if (!key) continue;
    const list = map.get(key) || [];
    list.push(s);
    map.set(key, list);
  }
  return Array.from(map.values()).filter((group) => group.length > 1);
}
