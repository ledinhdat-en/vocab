import { normalizeAnswer } from './normalize';

export interface ParsedWordEntry {
  term: string;
  hint?: string;
}

export interface ParsedWordListResult {
  entries: ParsedWordEntry[];
  skippedLines: number;
  withHints: number;
}

const VIETNAMESE_DIACRITIC_RE =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ]/;

const LIST_PREFIX_RE = /^(?:[-*•–—]\s+|\d+[.)]\s+)/;
const MD_SEPARATOR_RE = /^\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/;
const PURE_INDEX_RE = /^#?\d+[.)]?$/;

const HEADER_TERM_KEYS = new Set([
  'tu',
  'cum tu',
  'tu cum tu',
  'tu vung',
  'tu moi',
  'term',
  'word',
  'words',
  'phrase',
  'phrases',
  'vocabulary',
  'vocab',
  'expression',
  'collocation',
  'idiom',
  'item',
  'english',
  'stt',
  '#',
  'no',
  'loai',
  'pos',
]);

const HEADER_MEANING_RE =
  /(?:nghĩa|ý nghĩa|điểm cần nhớ|giải thích|ghi chú|ví dụ|loại từ|phiên âm|meaning|definition|translation|note|example|context|vietnamese)/i;

function stripAsciiVietnameseHeaderKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9#]+/g, ' ')
    .trim();
}

function isHeaderRow(term: string, hint?: string): boolean {
  const key = stripAsciiVietnameseHeaderKey(term);
  if (HEADER_TERM_KEYS.has(key)) {
    if (!hint || HEADER_MEANING_RE.test(hint)) return true;
    // Even if hint is short like "Loại" or "Nghĩa", treat "Từ / cụm từ" style header as header
    if (key === 'tu cum tu' || key === 'cum tu' || key === 'tu vung' || key === 'term' || key === 'word') {
      return true;
    }
  }
  return false;
}

function looksLikeEnglishTerm(raw: string): boolean {
  const clean = raw.trim();
  if (!clean || clean.length > 100) return false;
  if (VIETNAMESE_DIACRITIC_RE.test(clean)) return false;
  if (!/[a-zA-Z]/.test(clean)) return false;
  return true;
}

function splitStructuredColumns(cols: string[]): { term: string; hint?: string } | null {
  const cleaned = cols.map((c) => c.trim()).filter((c) => c.length > 0);
  if (!cleaned.length) return null;

  // Handle "STT | Term | Meaning" or "1\tsteppe\tthảo nguyên"
  let startIdx = 0;
  if (cleaned.length >= 2 && PURE_INDEX_RE.test(cleaned[0]!)) {
    startIdx = 1;
  }
  const term = cleaned[startIdx];
  if (!term) return null;
  const hintParts = cleaned.slice(startIdx + 1);
  const hint = hintParts.length ? hintParts.join('; ').trim() : undefined;
  return { term, hint };
}

function splitGlossaryLine(line: string): { term: string; hint?: string } | null {
  // Colon separator (e.g. "steppe: thảo nguyên")
  const colonIdx = line.indexOf(':');
  if (colonIdx > 0) {
    const left = line.slice(0, colonIdx).trim();
    const right = line.slice(colonIdx + 1).trim();
    if (!right) return null; // Heading/intro line like "Đây là phần cần lưu ý:"
    if (looksLikeEnglishTerm(left) && left.split(/\s+/).length <= 10) {
      return { term: left, hint: right };
    }
  }

  // Arrow / spaced dash separator (preserves hyphenated English words like "cut-off", "long-term")
  const arrowMatch = /^(.+?)\s+(?:→|->|=>|—|–|-)\s+(.+)$/.exec(line);
  if (arrowMatch) {
    const left = arrowMatch[1]!.trim();
    const right = arrowMatch[2]!.trim();
    if (looksLikeEnglishTerm(left) && right && left.split(/\s+/).length <= 10) {
      return { term: left, hint: right };
    }
  }

  return null;
}

/**
 * Parses arbitrary user-pasted vocabulary input without word-count caps:
 * - Tab-separated tables (ChatGPT, Gemini, Notion, Excel, Google Sheets)
 * - Markdown pipe tables (`| term | meaning |`)
 * - Glossary lines (`term: meaning`, `term - meaning`, `term → meaning`)
 * - Plain newline / comma / semicolon separated word lists
 * Automatically skips table headers, Markdown dividers, and Vietnamese prose/section headings.
 */
export function parseWordListInput(rawList: string): ParsedWordListResult {
  const seenIndex = new Map<string, number>();
  const entries: ParsedWordEntry[] = [];
  let skippedLines = 0;

  const pushEntry = (rawTerm: string, rawHint?: string): boolean => {
    const term = rawTerm.replace(LIST_PREFIX_RE, '').replace(/\*\*/g, '').replace(/`/g, '').trim();
    if (!looksLikeEnglishTerm(term)) return false;
    const hint = rawHint?.trim() ? rawHint.trim() : undefined;
    if (isHeaderRow(term, hint)) return false;

    const norm = normalizeAnswer(term);
    if (!norm) return false;
    const existingIdx = seenIndex.get(norm);
    if (existingIdx !== undefined) {
      if (hint && !entries[existingIdx]!.hint) {
        entries[existingIdx]!.hint = hint;
      }
      return true;
    }

    seenIndex.set(norm, entries.length);
    entries.push(hint ? { term, hint } : { term });
    return true;
  };

  const lines = String(rawList || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // 1. Markdown separator line (| --- | --- |)
    if (MD_SEPARATOR_RE.test(trimmed)) {
      skippedLines += 1;
      continue;
    }

    // 2. Tab-separated row (TSV from Excel / Google Sheets / ChatGPT / Notion)
    if (trimmed.includes('\t')) {
      const parsed = splitStructuredColumns(trimmed.split(/\t+/));
      if (!parsed || !pushEntry(parsed.term, parsed.hint)) {
        skippedLines += 1;
      }
      continue;
    }

    // 3. Markdown pipe table row (`| steppe | thảo nguyên |`)
    if (trimmed.includes('|') && trimmed.split('|').filter((p) => p.trim()).length >= 2) {
      const outerStripped = trimmed.replace(/^\|/, '').replace(/\|$/, '');
      const parsed = splitStructuredColumns(outerStripped.split('|'));
      if (!parsed || !pushEntry(parsed.term, parsed.hint)) {
        skippedLines += 1;
      }
      continue;
    }

    const stripped = trimmed.replace(LIST_PREFIX_RE, '').trim();

    // 4. Glossary line (`term: meaning` or `term — meaning` or `term -> meaning`)
    const glossary = splitGlossaryLine(stripped);
    if (glossary) {
      if (!pushEntry(glossary.term, glossary.hint)) {
        skippedLines += 1;
      }
      continue;
    }

    // 5. Skip Vietnamese prose / section headings / intro lines ending with ':'
    if (VIETNAMESE_DIACRITIC_RE.test(stripped) || stripped.endsWith(':')) {
      skippedLines += 1;
      continue;
    }

    // 6. Plain comma/semicolon-separated English word list line
    const parts = stripped.split(/[,;]+/).map((p) => p.trim()).filter(Boolean);
    let addedAny = false;
    for (const part of parts) {
      if (pushEntry(part)) addedAny = true;
    }
    if (!addedAny) skippedLines += 1;
  }

  return {
    entries,
    skippedLines,
    withHints: entries.filter((e) => Boolean(e.hint)).length,
  };
}

export function formatWordEntryForPrompt(entry: ParsedWordEntry): string {
  if (!entry.hint) return entry.term;
  return `${entry.term} (target Vietnamese meaning/context: ${entry.hint.slice(0, 240)})`;
}
