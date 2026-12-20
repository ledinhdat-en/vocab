import type { VocabularySet } from '@/core/domain/collection';
import type { UserProgress } from '@/core/domain/progress';
import { inferExpressionType, type VocabularyItem } from '@/core/domain/vocabulary';

export type CefrLevel = 'B1' | 'B2' | 'C1' | 'C2';

export type DomainTopicId =
  | 'environment'
  | 'technology'
  | 'economy'
  | 'work'
  | 'society'
  | 'law_politics'
  | 'education'
  | 'health'
  | 'culture'
  | 'urban';

export type AcademicSkillTopicId =
  | 'change_impact'
  | 'reasoning'
  | 'behavior'
  | 'communication';

export type TopicId = DomainTopicId | AcademicSkillTopicId | 'academic';

export const CEFR_LEVELS: readonly CefrLevel[] = ['B1', 'B2', 'C1', 'C2'];

export const DOMAIN_TOPIC_IDS: readonly DomainTopicId[] = [
  'environment',
  'technology',
  'economy',
  'work',
  'society',
  'law_politics',
  'education',
  'health',
  'culture',
  'urban',
];

export const ACADEMIC_SKILL_TOPIC_IDS: readonly AcademicSkillTopicId[] = [
  'change_impact',
  'reasoning',
  'behavior',
  'communication',
];

export const TOPIC_IDS: readonly TopicId[] = [
  ...DOMAIN_TOPIC_IDS,
  ...ACADEMIC_SKILL_TOPIC_IDS,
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
  domainTopics: SmartGroup[];
  academicTopics: SmartGroup[];
  topics: SmartGroup[];
  phrases: SmartGroup | null;
}

const EXPLICIT_TAG_ALIASES: Record<string, TopicId> = {
  environment: 'environment',
  climate: 'environment',
  nature: 'environment',
  technology: 'technology',
  tech: 'technology',
  science: 'technology',
  economy: 'economy',
  finance: 'economy',
  business: 'economy',
  work: 'work',
  career: 'work',
  productivity: 'work',
  society: 'society',
  community: 'society',
  social: 'society',
  law_politics: 'law_politics',
  politics: 'law_politics',
  law: 'law_politics',
  conflict: 'law_politics',
  geopolitics: 'law_politics',
  education: 'education',
  school: 'education',
  health: 'health',
  medicine: 'health',
  medical: 'health',
  culture: 'culture',
  media: 'culture',
  history: 'culture',
  art: 'culture',
  urban: 'urban',
  city: 'urban',
  transport: 'urban',
  lifestyle: 'urban',
  change_impact: 'change_impact',
  change: 'change_impact',
  impact: 'change_impact',
  cause_effect: 'change_impact',
  reasoning: 'reasoning',
  logic: 'reasoning',
  evaluation: 'reasoning',
  behavior: 'behavior',
  psychology: 'behavior',
  mindset: 'behavior',
  emotion: 'behavior',
  communication: 'communication',
  debate: 'communication',
  expression: 'communication',
};

type ClassifiedTopicId = Exclude<TopicId, 'academic'>;

/**
 * Rich bilingual root/keyword matchers for 14 semantic topics.
 * ASCII entries ending in `*` match prefixes (e.g. `mitigat*` -> mitigate/mitigating/mitigation).
 */
const TOPIC_KEYWORDS: Record<ClassifiedTopicId, string[]> = {
  environment: [
    'environm*', 'climat*', 'emiss*', 'pollut*', 'carbon', 'ecosyst*', 'ecolog*',
    'sustainab*', 'renewab*', 'wildlife', 'biodivers*', 'deforest*', 'drought', 'flood*',
    'recycl*', 'waste', 'energy', 'conservat*', 'habitat*', 'glacier*', 'species', 'fossil',
    'extinct*', 'greenhouse', 'solar', 'contaminat*', 'erosion', 'organic',
    'môi trường', 'khí hậu', 'sinh thái', 'ô nhiễm', 'bền vững', 'năng lượng', 'khí thải',
    'thiên nhiên', 'tài nguyên', 'tuyệt chủng', 'rác thải', 'tái chế',
  ],
  technology: [
    'technolog*', 'digital*', 'comput*', 'software', 'hardware', 'internet', 'algorithm*',
    'data', 'cyber*', 'artificial intelligence', 'automat*', 'robot*', 'scien*', 'research*',
    'experiment*', 'innovat*', 'device*', 'network*', 'engineer*', 'virtual', 'semiconductor',
    'biotech*', 'genetic*', 'satellite', 'quantum', 'silicon', 'smartphon*', 'cybersecurity',
    'công nghệ', 'khoa học', 'kỹ thuật', 'dữ liệu', 'trí tuệ nhân tạo', 'tự động', 'phần mềm',
    'nghiên cứu', 'phát minh', 'thiết bị', 'thuật toán', 'số hóa',
  ],
  economy: [
    'econom*', 'financ*', 'market*', 'trade', 'trading', 'business*', 'corporat*', 'industr*',
    'commerc*', 'invest*', 'profit*', 'revenue', 'inflat*', 'budget*', 'debt*', 'tax*',
    'consum*', 'capital*', 'monopol*', 'subsid*', 'tariff*', 'recession', 'prosper*',
    'affordab*', 'expenditure', 'wealth', 'bankrupt*', 'commodit*', 'fiscal', 'monetary',
    'kinh tế', 'tài chính', 'thị trường', 'kinh doanh', 'thương mại', 'đầu tư', 'lợi nhuận',
    'lạm phát', 'ngân sách', 'doanh nghiệp', 'tiêu dùng', 'thuế', 'suy thoái', 'thịnh vượng',
  ],
  work: [
    'career*', 'employ*', 'unemploy*', 'workplace', 'workload', 'colleague*', 'collaborat*',
    'delegat*', 'proficien*', 'expertis*', 'entrepreneur*', 'burnout', 'salary', 'wage*',
    'competenc*', 'productiv*', 'efficien*', 'streamlin*', 'benchmark*', 'milestone*',
    'mentor*', 'recruit*', 'promot*', 'profession*', 'vocation*', 'occupat*', 'manager*',
    'leadership', 'freelanc*', 'telecommut*', 'apprentice*', 'internship',
    'sự nghiệp', 'nghề nghiệp', 'công việc', 'việc làm', 'đồng nghiệp', 'năng suất',
    'hiệu suất', 'chuyên môn', 'tuyển dụng', 'thăng tiến', 'lãnh đạo', 'khởi nghiệp', 'lương',
  ],
  society: [
    'societ*', 'social', 'communit*', 'citizen*', 'migrat*', 'immigra*', 'refugee*',
    'povert*', 'inequal*', 'demograph*', 'elderly', 'generat*', 'welfare', 'diversit*',
    'marginaliz*', 'household*', 'family', 'volunteer*', 'charit*', 'civic', 'cohesion',
    'stigma*', 'discriminat*', 'gender', 'ethnic*', 'population', 'homeless*', 'solidarity',
    'xã hội', 'cộng đồng', 'công dân', 'nhập cư', 'tị nạn', 'nghèo đói', 'bất bình đẳng',
    'dân số', 'phúc lợi', 'đa dạng', 'phân biệt đối xử', 'kỳ thị', 'tình nguyện', 'thế hệ',
  ],
  law_politics: [
    'govern*', 'polic*', 'politic*', 'geopolitic*', 'war*', 'conflict*', 'militar*', 'peace*',
    'law*', 'legal*', 'justic*', 'crim*', 'right*', 'humanitarian', 'democra*', 'legislat*',
    'regulat*', 'sanction*', 'treaty', 'sovereign*', 'diploma*', 'regime*', 'insurgen*',
    'ceasefire', 'prosecut*', 'verdict', 'constitut*', 'jurisdict*', 'corrupt*', 'accountab*',
    'reform*', 'parliamen*', 'elect*', 'authoritar*', 'invasion', 'rebellion', 'coup', 'troop*',
    'chính trị', 'chính phủ', 'pháp luật', 'luật pháp', 'chiến tranh', 'xung đột', 'quân sự',
    'nhân quyền', 'chính sách', 'ngoại giao', 'trừng phạt', 'tham nhũng', 'cải cách', 'chủ quyền',
    'tội phạm', 'công lý', 'tòa án', 'hòa bình', 'nhân đạo',
  ],
  education: [
    'educat*', 'school*', 'universit*', 'colleg*', 'student*', 'teacher*', 'curriculum',
    'learn*', 'study', 'studying', 'exam*', 'literac*', 'scholarship*', 'campus', 'degree*',
    'pedagog*', 'lectur*', 'tuition', 'classroom', 'syllabus', 'enroll*', 'graduat*',
    'dissertat*', 'thesis', 'mentorship', 'extracurricular', 'vocational', 'pupil*',
    'giáo dục', 'học tập', 'trường học', 'đại học', 'sinh viên', 'học sinh', 'giảng dạy',
    'chương trình học', 'học bổng', 'học phí', 'tốt nghiệp', 'kiến thức', 'đào tạo',
  ],
  health: [
    'health*', 'medic*', 'disease*', 'illness*', 'therap*', 'nutrit*', 'diet*', 'vaccin*',
    'hospital*', 'symptom*', 'treatm*', 'wellbeing', 'well-being', 'longevit*', 'chronic',
    'sleep*', 'immun*', 'infect*', 'pandemic', 'epidemic', 'diagnos*', 'obes*', 'sedentary',
    'rehabilitat*', 'surger*', 'pharmaceut*', 'fitness', 'hygiene', 'pathogen', 'disorder*',
    'sức khỏe', 'y tế', 'bệnh', 'dinh dưỡng', 'điều trị', 'triệu chứng', 'thuốc', 'miễn dịch',
    'dịch bệnh', 'chẩn đoán', 'béo phì', 'phẫu thuật', 'bệnh viện', 'tuổi thọ', 'thể chất',
  ],
  culture: [
    'cultur*', 'media', 'art*', 'music*', 'literat*', 'histor*', 'heritag*', 'tradit*',
    'languag*', 'journalis*', 'news', 'broadcast*', 'film*', 'cinema', 'touris*', 'travel*',
    'relig*', 'identit*', 'festiv*', 'custom*', 'museum*', 'folklore', 'aesthetic*', 'ritual*',
    'censorship', 'propaganda', 'celebrity', 'entertain*', 'culinary', 'cuisine', 'monument*',
    'văn hóa', 'lịch sử', 'truyền thông', 'báo chí', 'nghệ thuật', 'truyền thống', 'di sản',
    'du lịch', 'ngôn ngữ', 'bản sắc', 'tôn giáo', 'lễ hội', 'ẩm thực', 'giải trí', 'thẩm mỹ',
  ],
  urban: [
    'urban*', 'infrastructur*', 'commut*', 'congest*', 'metropol*', 'resident*', 'amenit*',
    'pedestrian*', 'housing', 'suburb*', 'sanitat*', 'transport*', 'transit', 'sprawl',
    'architect*', 'renovat*', 'gentrific*', 'municipal*', 'livab*', 'traffic', 'skyscraper*',
    'rural', 'agricult*', 'zoning', 'neighborhood*', 'neighbourhood*', 'public space', 'dwelling',
    'đô thị', 'hạ tầng', 'giao thông', 'tắc nghẽn', 'kẹt xe', 'nhà ở', 'ngoại ô', 'kiến trúc',
    'cải tạo', 'nông thôn', 'khu dân cư', 'tiện ích', 'đi lại', 'đời sống',
  ],
  change_impact: [
    'mitigat*', 'exacerbat*', 'fluctuat*', 'deteriorat*', 'accelerat*', 'diminish*', 'bolster*',
    'undermin*', 'escalat*', 'transform*', 'repercuss*', 'catalys*', 'trigger*', 'alleviat*',
    'curb*', 'surge*', 'plummet*', 'stagnat*', 'intensif*', 'proliferat*', 'disrupt*', 'erod*',
    'declin*', 'soar*', 'dwindl*', 'stabiliz*', 'destabiliz*', 'revers*', 'shift*', 'evolve*',
    'consequen*', 'aftermath', 'ramificat*', 'impact*', 'influence*', 'imped*', 'hinder*',
    'foster*', 'facilitat*', 'stimulat*', 'hamper*', 'curtail*', 'offset*', 'outweigh*',
    'giảm nhẹ', 'giảm thiểu', 'làm trầm trọng', 'biến động', 'suy thoái', 'suy giảm', 'tăng tốc',
    'thúc đẩy', 'củng cố', 'làm suy yếu', 'leo thang', 'biến đổi', 'hệ quả', 'tác động', 'ảnh hưởng',
    'chất xúc tác', 'kìm hãm', 'cản trở', 'bùng nổ', 'trì trệ', 'xói mòn', 'đảo ngược',
  ],
  reasoning: [
    'substant*', 'imperativ*', 'pragmat*', 'viab*', 'plausib*', 'ambigu*', 'coheren*',
    'paradox*', 'implicat*', 'prerequisit*', 'discrepanc*', 'crucial', 'pivotal', 'paramount',
    'negligib*', 'arbitrar*', 'inherent*', 'inevitab*', 'predominan*', 'ubiquit*', 'pervasiv*',
    'notabl*', 'remarkab*', 'significan*', 'considerab*', 'marginal', 'trivial', 'fundamental',
    'essential', 'indispensab*', 'obsolete', 'redundant', 'tangible', 'abstract', 'hypothe*',
    'theor*', 'empiric*', 'eviden*', 'criteri*', 'valid*', 'fallac*', 'ration*', 'logical',
    'scrutiniz*', 'evaluat*', 'assess*', 'distinguish*', 'differenti*', 'correlat*', 'infer*',
    'đáng kể', 'cấp thiết', 'thiết yếu', 'thực dụng', 'khả thi', 'hợp lý', 'mơ hồ', 'mạch lạc',
    'nghịch lý', 'tiên quyết', 'khác biệt', 'then chốt', 'tất yếu', 'khắp nơi', 'phổ biến',
    'không đáng kể', 'tùy tiện', 'vốn có', 'cốt lõi', 'lỗi thời', 'dư thừa', 'hữu hình', 'giả thuyết',
    'đánh giá', 'phân tích', 'phân biệt', 'bằng chứng', 'lập luận', 'suy luận',
  ],
  behavior: [
    'resilien*', 'persever*', 'empath*', 'altruis*', 'complacen*', 'skeptic*', 'sceptic*',
    'bias*', 'prejudic*', 'incentiv*', 'motivat*', 'impuls*', 'conform*', 'autonom*',
    'adaptab*', 'diligen*', 'conscient*', 'reluctan*', 'prone', 'inclin*', 'temperament*',
    'psycholog*', 'cognitiv*', 'mental*', 'anxiet*', 'stress*', 'habit*', 'attitud*',
    'percept*', 'behavio*', 'ego*', 'narciss*', 'apathy', 'apath*', 'vulnerab*', 'optimis*',
    'pessimis*', 'stubborn*', 'reckless*', 'cautious*', 'hesitat*', 'ambiti*', 'gratitud*',
    'kiên cường', 'bền bỉ', 'đồng cảm', 'vị tha', 'tự mãn', 'hoài nghi', 'thiên vị', 'định kiến',
    'động lực', 'khích lệ', 'bốc đồng', 'tuân theo', 'tự chủ', 'thích nghi', 'siêng năng', 'miễn cưỡng',
    'tâm lý', 'nhận thức', 'thói quen', 'thái độ', 'hành vi', 'thờ ơ', 'dễ tổn thương', 'lạc quan',
    'bi quan', 'lo âu', 'căng thẳng', 'tham vọng', 'thận trọng', 'do dự',
  ],
  communication: [
    'articulat*', 'eloquen*', 'convey*', 'assert*', 'advocat*', 'persuad*', 'persuas*',
    'rhetoric*', 'concis*', 'explicit*', 'implicit*', 'ambivalen*', 'negotiat*', 'dialogu*',
    'consensu*', 'disput*', 'controvers*', 'narrativ*', 'discours*', 'elicit*', 'reiterat*',
    'refut*', 'corroborat*', 'rebut*', 'alleg*', 'claim*', 'argu*', 'debat*', 'clarif*',
    'elaborat*', 'exaggerat*', 'understat*', 'allud*', 'insinuat*', 'denounc*', 'condemn*',
    'endors*', 'acknowl*', 'conced*', 'emphasiz*', 'highlight*', 'depict*', 'portray*',
    'diễn đạt', 'truyền đạt', 'lưu loát', 'khẳng định', 'ủng hộ', 'thuyết phục', 'súc tích',
    'rõ ràng', 'ngầm hiểu', 'đàm phán', 'đối thoại', 'đồng thuận', 'tranh chấp', 'tranh cãi',
    'bác bỏ', 'cáo buộc', 'tranh luận', 'làm rõ', 'phóng đại', 'lên án', 'thừa nhận', 'nhấn mạnh',
    'miêu tả', 'nhắc lại', 'lập luận',
  ],
};

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const COMPILED_TOPIC_MATCHERS: Record<ClassifiedTopicId, RegExp[]> = Object.fromEntries(
  (Object.entries(TOPIC_KEYWORDS) as [ClassifiedTopicId, string[]][]).map(([topic, words]) => [
    topic,
    words.map((w) => {
      const lower = w.toLowerCase();
      if (lower.endsWith('*')) {
        const stem = lower.slice(0, -1);
        return new RegExp(`\\b${escapeRegex(stem)}[a-z]*\\b`, 'i');
      }
      const isAscii = /^[a-z0-9\s-]+$/.test(lower);
      return isAscii ? new RegExp(`\\b${escapeRegex(lower)}\\b`, 'i') : new RegExp(escapeRegex(lower), 'i');
    }),
  ])
) as Record<ClassifiedTopicId, RegExp[]>;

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
 * Infers the single best-matching topic across 14 semantic categories (offline, zero AI cost).
 * Explicit tags > term/definition/meaning/collocations > examples/synonyms/source.
 */
export function inferPrimaryTopic(item: VocabularyItem): TopicId {
  const tags = Array.isArray(item.tags) ? item.tags : [];
  for (const rawTag of tags) {
    const key = String(rawTag || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    const alias = EXPLICIT_TAG_ALIASES[key];
    if (alias) return alias;
  }

  const tagsText = tags.join(' ').toLowerCase();
  const primaryText = [
    item.term,
    item.definition_en,
    (item.meanings_vi || []).join(' '),
    (item.collocations || []).join(' '),
  ]
    .join(' ')
    .toLowerCase();

  const secondaryText = [
    (item.synonyms || []).join(' '),
    (item.antonyms || []).join(' '),
    item.source_title || '',
    item.original_sentence || '',
    (item.examples || []).map((e) => `${e.en} ${e.vi || ''}`).join(' '),
  ]
    .join(' ')
    .toLowerCase();

  let bestTopic: TopicId = 'academic';
  let bestScore = 0;

  for (const topic of Object.keys(COMPILED_TOPIC_MATCHERS) as ClassifiedTopicId[]) {
    let score = 0;
    for (const re of COMPILED_TOPIC_MATCHERS[topic]) {
      if (tagsText && re.test(tagsText)) score += 4;
      if (re.test(primaryText)) score += 2;
      else if (secondaryText && re.test(secondaryText)) score += 0.75;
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
 * Checks if a filter identifier is a smart virtual filter (cefr:, topic:, type:, expr:).
 */
export function isSmartFilter(filter: string): boolean {
  return (
    filter.startsWith('cefr:') ||
    filter.startsWith('topic:') ||
    filter.startsWith('expr:') ||
    filter === 'type:phrases'
  );
}

export function matchesSmartFilter(item: VocabularyItem, filter: string): boolean {
  if (filter.startsWith('cefr:')) {
    return inferCefrLevel(item) === filter.slice(5);
  }
  if (filter.startsWith('topic:')) {
    return inferPrimaryTopic(item) === filter.slice(6);
  }
  if (filter.startsWith('expr:')) {
    const expr =
      item.expression_type ??
      inferExpressionType({
        term: item.term,
        pos: item.pos,
        item_type: item.item_type,
      });
    return expr === filter.slice(5);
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

  const domainSet = new Set<string>(DOMAIN_TOPIC_IDS);
  const domainTopics = Array.from(topicBuckets.values())
    .filter((g) => g.count > 0 && domainSet.has(g.key))
    .sort((a, b) => b.count - a.count);

  const academicTopics = Array.from(topicBuckets.values())
    .filter((g) => g.count > 0 && !domainSet.has(g.key))
    .sort((a, b) => {
      // Keep generic 'academic' fallback at the end
      if (a.key === 'academic') return 1;
      if (b.key === 'academic') return -1;
      return b.count - a.count;
    });

  const topics = [...domainTopics, ...academicTopics].sort((a, b) => b.count - a.count);
  const cefr = CEFR_LEVELS.map((lvl) => cefrBuckets.get(lvl)!);

  return {
    cefr,
    domainTopics,
    academicTopics,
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
