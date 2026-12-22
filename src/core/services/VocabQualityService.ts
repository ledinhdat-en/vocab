import {
  deriveVerificationStatus,
  EXPRESSION_TYPES,
  inferExpressionType,
  isSentenceStructureTerm,
  type ExpressionType,
  type VerificationStatus,
  type VocabularyItem,
} from '@/core/domain/vocabulary';

export type VocabQualityIssueCode =
  | 'mislabeled_structure'
  | 'mislabeled_phrasal_verb'
  | 'unlemmatized_term'
  | 'tautological_collocation'
  | 'awkward_antonym'
  | 'free_phrase_suspect'
  | 'missing_ipa'
  | 'missing_meaning';

export interface VocabQualityIssue {
  code: VocabQualityIssueCode;
  severity: 'warning' | 'info';
  field: 'pos' | 'term' | 'collocations' | 'antonyms' | 'ipa' | 'meanings_vi';
  messageVi: string;
  messageEn: string;
}

export interface DatasetHealthSummary {
  totalItems: number;
  aiGeneratedCount: number;
  withOriginalSentenceCount: number;
  byExpressionType: Record<ExpressionType, number>;
  byVerificationStatus: Record<VerificationStatus, number>;
  flaggedItems: { item: VocabularyItem; issues: VocabQualityIssue[] }[];
}

const PHRASAL_PARTICLES = new Set([
  'up',
  'down',
  'in',
  'out',
  'on',
  'off',
  'over',
  'under',
  'away',
  'back',
  'through',
  'along',
  'around',
  'about',
  'across',
  'after',
  'against',
  'apart',
  'aside',
  'ahead',
  'behind',
  'by',
  'for',
  'forth',
  'forward',
  'into',
  'onto',
  'to',
  'together',
  'upon',
  'with',
  'without',
  'from',
  'of',
  'at',
]);

const OBJECT_PLACEHOLDERS = new Set([
  'sb',
  'sth',
  'somebody',
  'something',
  'someone',
  'oneself',
  'it',
  'them',
]);

const ADJECTIVE_OR_PARTICIPLE_HEADS = new Set([
  'struck',
  'based',
  'keen',
  'devoid',
  'fraught',
  'intent',
  'bent',
  'hooked',
  'accustomed',
  'addicted',
  'opposed',
  'committed',
  'dedicated',
  'devoted',
  'exposed',
  'immune',
  'prone',
  'subject',
  'tantamount',
  'akin',
  'privy',
  'short',
  'indicative',
  'reminiscent',
]);

const IRREGULAR_PARTICIPLE_HEADS = new Set([
  'taken',
  'driven',
  'broken',
  'chosen',
  'fallen',
  'forgotten',
  'given',
  'grown',
  'hidden',
  'proven',
  'risen',
  'shaken',
  'shown',
  'spoken',
  'stolen',
  'thrown',
  'worn',
  'written',
  'borne',
  'begun',
  'shrunk',
  'sunk',
  'swum',
  'woken',
]);

const COMPARATIVE_OR_SUPERLATIVE_ADJECTIVES = new Set([
  'slimmer',
  'slimmest',
  'bigger',
  'biggest',
  'smaller',
  'smallest',
  'larger',
  'largest',
  'wider',
  'widest',
  'broader',
  'broadest',
  'higher',
  'highest',
  'lower',
  'lowest',
  'faster',
  'fastest',
  'slower',
  'slowest',
  'cheaper',
  'cheapest',
  'deeper',
  'deepest',
  'easier',
  'easiest',
  'harder',
  'hardest',
  'older',
  'oldest',
  'younger',
  'youngest',
  'stronger',
  'strongest',
  'weaker',
  'weakest',
  'richer',
  'richest',
  'poorer',
  'poorest',
  'shorter',
  'shortest',
  'longer',
  'longest',
  'thicker',
  'thickest',
  'thinner',
  'thinnest',
  'warmer',
  'warmest',
  'cooler',
  'coolest',
  'clearer',
  'clearest',
  'closer',
  'closest',
  'safer',
  'safest',
  'simpler',
  'simplest',
  'stricter',
  'strictest',
  'tighter',
  'tightest',
  'tougher',
  'toughest',
]);

const REDUPLICATIVE_CONNECTORS = new Set(['by', 'to', 'after', 'and', 'in', 'upon', 'on', 'for']);

const FUNCTION_WORDS = new Set([
  'the',
  'a',
  'an',
  'of',
  'to',
  'in',
  'on',
  'for',
  'with',
  'at',
  'by',
  'from',
  'as',
  'into',
  'over',
  'under',
  'between',
  'among',
  'through',
  'and',
  'or',
  'that',
  'this',
  'its',
  'their',
  'one',
  'ones',
]);

const FREE_ING_MODIFIERS = new Set([
  'shrinking',
  'growing',
  'increasing',
  'decreasing',
  'changing',
  'rising',
  'falling',
  'developing',
  'emerging',
  'existing',
  'remaining',
  'declining',
  'expanding',
  'shifting',
]);

function normalizeMorphRoot(word: string): string {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (w.startsWith('strength')) return 'strong';
  if (w.startsWith('length')) return 'long';
  if (w.startsWith('width')) return 'wide';
  if (w.startsWith('depth')) return 'deep';
  if (w.startsWith('height')) return 'high';
  return w
    .replace(/(ingly|edly|ment|tion|sion|ness|able|ible|ingly|ing|ers|est|ly|ed|er|es|s)$/, '')
    .slice(0, 6);
}

export function hasTautologicalRootRepetition(phrase: string): boolean {
  const tokens = phrase
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z-]/g, ''))
    .filter(Boolean);

  if (tokens.length < 2) return false;
  // Exempt natural English reduplicative idioms like "step by step", "day to day", "more and more"
  if (
    tokens.length === 3 &&
    tokens[0] === tokens[2] &&
    REDUPLICATIVE_CONNECTORS.has(tokens[1]!)
  ) {
    return false;
  }

  const seenRoots = new Map<string, string>();
  for (const tok of tokens) {
    if (FUNCTION_WORDS.has(tok) || tok.length < 5) continue;
    const root = normalizeMorphRoot(tok);
    if (root.length < 4) continue;
    const prev = seenRoots.get(root);
    if (prev) {
      return true;
    }
    seenRoots.set(root, tok);
  }
  return false;
}

export function isAwkwardAntonym(antonym: string): boolean {
  const clean = antonym.trim().toLowerCase();
  if (!clean) return false;
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 3) return true;
  if (clean.startsWith('not ') || clean.startsWith('non ')) return true;
  if (
    words.length === 2 &&
    words[0]!.endsWith('ly') &&
    (words[1] === 'unconscious' ||
      words[1] === 'unaware' ||
      words[1] === 'unminded' ||
      words[1]!.startsWith('non-'))
  ) {
    return true;
  }
  return false;
}

/**
 * Runs instant (0ms, offline) linguistic quality checks on any vocabulary item or AI candidate.
 */
export function inspectVocabularyQuality(item: {
  term: string;
  pos?: string;
  ipa?: string;
  expression_type?: ExpressionType;
  meanings_vi?: string[];
  collocations?: string[];
  antonyms?: string[];
}): VocabQualityIssue[] {
  const issues: VocabQualityIssue[] = [];
  const term = String(item.term || '').trim();
  const lowerTerm = term.toLowerCase();
  const words = lowerTerm.split(/\s+/).filter(Boolean);
  const pos = String(item.pos || '').trim().toLowerCase();
  const exprType =
    item.expression_type ??
    inferExpressionType({
      term,
      pos: item.pos,
    });

  // 0. Mislabeled sentence structure (e.g. "a fondness for something comes through in something" labeled as collocation)
  if (
    isSentenceStructureTerm(term, item.pos) &&
    (!/\b(structure|pattern|construction)\b/i.test(pos) || item.expression_type !== 'structure')
  ) {
    issues.push({
      code: 'mislabeled_structure',
      severity: 'warning',
      field: 'pos',
      messageVi: `"${term}" là cấu trúc câu (structure), đang bị gắn sai nhãn "${item.pos || 'collocation'}".`,
      messageEn: `"${term}" is a grammatical/sentence structure, currently mislabeled as "${item.pos || 'collocation'}".`,
    });
  }

  // 1. Mislabeled phrasal verb (e.g. "struck on", "taken shape", "keen on")
  if (pos.includes('phrasal')) {
    const first = words[0] || '';
    const second = words[1] || '';
    const particleCandidate = OBJECT_PLACEHOLDERS.has(second) ? words[2] || '' : second;
    const isAdjOrParticipleHead =
      ADJECTIVE_OR_PARTICIPLE_HEADS.has(first) || IRREGULAR_PARTICIPLE_HEADS.has(first);
    const hasValidParticle = words.length >= 2 && PHRASAL_PARTICLES.has(particleCandidate);

    if (words.length < 2 || isAdjOrParticipleHead || !hasValidParticle) {
      issues.push({
        code: 'mislabeled_phrasal_verb',
        severity: 'warning',
        field: 'pos',
        messageVi: `"${term}" được gắn nhãn phrasal verb chưa chuẩn (nên phân loại là cụm cố định hoặc collocation).`,
        messageEn: `"${term}" is mislabeled as a phrasal verb (should be a fixed expression or collocation).`,
      });
    }
  }

  // 2. Unlemmatized head or comparative adjective (e.g. "taken shape" -> "take shape", "slimmer" -> "slim")
  if (words.length >= 2 && IRREGULAR_PARTICIPLE_HEADS.has(words[0]!)) {
    issues.push({
      code: 'unlemmatized_term',
      severity: 'warning',
      field: 'term',
      messageVi: `"${term}" đang ở dạng phân từ (V3); nên đưa về dạng nguyên mẫu (lemma).`,
      messageEn: `"${term}" starts with a past participle; normalize to base lemma form.`,
    });
  } else if (words.length === 1 && COMPARATIVE_OR_SUPERLATIVE_ADJECTIVES.has(lowerTerm)) {
    issues.push({
      code: 'unlemmatized_term',
      severity: 'warning',
      field: 'term',
      messageVi: `"${term}" đang ở dạng so sánh (-er/-est); nên lưu từ gốc để định nghĩa chính xác hơn.`,
      messageEn: `"${term}" is an inflected comparative/superlative; prefer the base adjective lemma.`,
    });
  }

  // 3. Free compositional noun phrase suspect (e.g. "shrinking open land")
  if (
    words.length === 3 &&
    FREE_ING_MODIFIERS.has(words[0]!) &&
    !words.some((w) => FUNCTION_WORDS.has(w))
  ) {
    issues.push({
      code: 'free_phrase_suspect',
      severity: 'info',
      field: 'term',
      messageVi: `"${term}" có dấu hiệu là cụm ghép tự do theo ngữ cảnh, không phải collocation cố định.`,
      messageEn: `"${term}" looks like a free compositional phrase rather than a fixed collocation.`,
    });
  }

  // 4. Tautological or bloated filler collocations (e.g. "strongly strengthening...", "loss of shrinking open land")
  const endsWithOpenPreposition = words.length >= 2 && PHRASAL_PARTICLES.has(words[words.length - 1]!);
  for (const col of item.collocations || []) {
    const cleanCol = col.trim();
    if (!cleanCol) continue;
    const colWords = cleanCol.split(/\s+/).filter(Boolean);
    const wrapsClosedLongPhrase =
      words.length >= 3 &&
      !endsWithOpenPreposition &&
      colWords.length >= words.length + 2 &&
      cleanCol.toLowerCase().includes(lowerTerm);

    if (hasTautologicalRootRepetition(cleanCol) || wrapsClosedLongPhrase || colWords.length >= 9) {
      issues.push({
        code: 'tautological_collocation',
        severity: 'warning',
        field: 'collocations',
        messageVi: `Collocation "${cleanCol}" lặp gốc từ hoặc ghép gượng để lấp đầy trường dữ liệu.`,
        messageEn: `Collocation "${cleanCol}" is tautological or artificially padded.`,
      });
      break;
    }
  }

  // 5. Awkward invented multi-word antonyms (e.g. "environmentally unconscious")
  for (const ant of item.antonyms || []) {
    if (isAwkwardAntonym(ant)) {
      issues.push({
        code: 'awkward_antonym',
        severity: 'warning',
        field: 'antonyms',
        messageVi: `Từ trái nghĩa "${ant}" thiếu tự nhiên (nên để trống nếu không có từ đối lập thực tế).`,
        messageEn: `Antonym "${ant}" sounds unnatural (leave empty when no idiomatic antonym exists).`,
      });
      break;
    }
  }

  // 6. Missing IPA on single words
  if (exprType === 'single_word' && !String(item.ipa || '').trim()) {
    issues.push({
      code: 'missing_ipa',
      severity: 'info',
      field: 'ipa',
      messageVi: `Từ đơn "${term}" chưa có phiên âm IPA.`,
      messageEn: `Single word "${term}" is missing IPA transcription.`,
    });
  }

  // 7. Placeholder or missing Vietnamese meaning
  const meanings = (item.meanings_vi || []).map((m) => m.trim()).filter(Boolean);
  if (!meanings.length || meanings[0] === '(chưa có nghĩa)') {
    issues.push({
      code: 'missing_meaning',
      severity: 'warning',
      field: 'meanings_vi',
      messageVi: `"${term}" chưa có nghĩa tiếng Việt chuẩn.`,
      messageEn: `"${term}" is missing a Vietnamese meaning.`,
    });
  }

  return issues;
}

export function summarizeDatasetHealth(items: VocabularyItem[]): DatasetHealthSummary {
  const active = items.filter((i) => !i.deleted_at);
  const byExpressionType: Record<ExpressionType, number> = {
    single_word: 0,
    collocation: 0,
    phrasal_verb: 0,
    idiom: 0,
    fixed_expression: 0,
    academic_phrase: 0,
    structure: 0,
  };
  const byVerificationStatus: Record<VerificationStatus, number> = {
    unverified: 0,
    ai_audited: 0,
    human_verified: 0,
  };

  let aiGeneratedCount = 0;
  let withOriginalSentenceCount = 0;
  const flaggedItems: { item: VocabularyItem; issues: VocabQualityIssue[] }[] = [];

  for (const item of active) {
    if (item.ai_generated) aiGeneratedCount += 1;
    if (item.original_sentence && item.original_sentence.trim()) {
      withOriginalSentenceCount += 1;
    }

    const expr =
      item.expression_type && EXPRESSION_TYPES.includes(item.expression_type)
        ? item.expression_type
        : inferExpressionType({
            term: item.term,
            pos: item.pos,
            item_type: item.item_type,
          });
    byExpressionType[expr] += 1;

    const ver = deriveVerificationStatus(item);
    byVerificationStatus[ver] += 1;

    const issues = inspectVocabularyQuality({
      ...item,
      expression_type: expr,
    });
    if (issues.length > 0) {
      flaggedItems.push({ item, issues });
    }
  }

  return {
    totalItems: active.length,
    aiGeneratedCount,
    withOriginalSentenceCount,
    byExpressionType,
    byVerificationStatus,
    flaggedItems,
  };
}

/**
 * Deterministically repairs clearly mislabeled structural & POS metadata on existing vocabulary records
 * (0 tokens, idempotent: returns null when the record already has accurate labels).
 */
export function repairVocabularyItemLabels(item: VocabularyItem): VocabularyItem | null {
  if (item.deleted_at) return null;
  const term = String(item.term || '').trim();
  if (!term) return null;

  const words = term.toLowerCase().split(/\s+/).filter(Boolean);
  const posLower = String(item.pos || '').trim().toLowerCase();

  let nextItemType = item.item_type;
  let nextExprType =
    item.expression_type ??
    inferExpressionType({
      term,
      pos: item.pos,
      item_type: item.item_type,
    });
  let nextPos = item.pos;
  let changed = false;

  // 1. Reclassify slot-bearing sentence structures mislabeled as collocation/phrase
  if (isSentenceStructureTerm(term, item.pos, item.item_type)) {
    if (nextItemType !== 'structure') {
      nextItemType = 'structure';
      changed = true;
    }
    if (nextExprType !== 'structure') {
      nextExprType = 'structure';
      changed = true;
    }
    if (!/\b(structure|pattern|construction)\b/i.test(posLower)) {
      nextPos = 'structure';
      changed = true;
    }
  } else if (posLower.includes('phrasal')) {
    // 2. Repair adjective+prep ("struck on") or verb+noun ("taken shape") mislabeled as phrasal verb
    const first = words[0] || '';
    const second = words[1] || '';
    const particleCandidate = OBJECT_PLACEHOLDERS.has(second) ? words[2] || '' : second;
    if (ADJECTIVE_OR_PARTICIPLE_HEADS.has(first)) {
      nextPos = 'adjective phrase';
      nextExprType = 'fixed_expression';
      changed = true;
    } else if (
      words.length >= 2 &&
      (!PHRASAL_PARTICLES.has(particleCandidate) || IRREGULAR_PARTICIPLE_HEADS.has(first))
    ) {
      nextPos = 'collocation';
      nextExprType = 'collocation';
      changed = true;
    }
  }

  if (!changed) return null;

  return {
    ...item,
    item_type: nextItemType,
    expression_type: nextExprType,
    pos: nextPos,
    revision: (item.revision || 1) + 1,
    updated_at: new Date().toISOString(),
  };
}
