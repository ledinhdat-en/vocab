import {
  deriveVerificationStatus,
  inferExpressionType,
  type VocabularyItem,
} from '@/core/domain/vocabulary';
import type { VocabularySet, VocabularySetItem } from '@/core/domain/collection';
import type { PracticeLog, UserProgress } from '@/core/domain/progress';
import { normalizeRawVocabularyItem } from '@/core/schemas/vocabulary.schema';

export interface LexiFlowBackupPayload {
  schema_version: '2.0';
  exported_at: string;
  sets: VocabularySet[];
  items: VocabularyItem[];
  set_items: VocabularySetItem[];
  progress: UserProgress[];
  logs: PracticeLog[];
}

export function buildJsonBackup(data: Omit<LexiFlowBackupPayload, 'schema_version' | 'exported_at'>): string {
  const enrichedItems = data.items.map((it) => ({
    ...it,
    expression_type: inferExpressionType({
      term: it.term,
      pos: it.pos,
      item_type: it.item_type,
      explicit: it.expression_type,
    }),
    verification_status: deriveVerificationStatus(it),
    verified_fields: it.verified_fields ?? it.ai_meta?.verified_fields ?? [],
    confidence: null,
  }));
  const payload: LexiFlowBackupPayload = {
    schema_version: '2.0',
    exported_at: new Date().toISOString(),
    ...data,
    items: enrichedItems,
  };
  return JSON.stringify(payload, null, 2);
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeTsvCell(val: unknown): string {
  return String(val ?? '').replace(/[\t\r\n]+/g, ' ').trim();
}

export function exportItemsToCsv(items: VocabularyItem[], progressMap: Record<string, UserProgress> = {}): string {
  const headers = [
    'term',
    'expression_type',
    'pos',
    'ipa',
    'meanings_vi',
    'definition_en',
    'usage_note',
    'collocations',
    'synonyms',
    'antonyms',
    'original_sentence',
    'example_en',
    'example_vi',
    'tags',
    'difficulty',
    'verification_status',
    'status',
    'mastery',
    'source_type',
    'source_title',
  ];
  const rows = items.map((it) => {
    const p = progressMap[it.id];
    const ex = it.examples[0];
    return [
      it.term,
      inferExpressionType({
        term: it.term,
        pos: it.pos,
        item_type: it.item_type,
        explicit: it.expression_type,
      }),
      it.pos,
      it.ipa,
      it.meanings_vi.join('; '),
      it.definition_en,
      it.usage_note || '',
      it.collocations.join('; '),
      it.synonyms.join('; '),
      it.antonyms.join('; '),
      it.original_sentence || '',
      ex?.en || '',
      ex?.vi || '',
      it.tags.join('; '),
      it.difficulty,
      deriveVerificationStatus(it),
      p?.status || 'new',
      p?.mastery ?? 0,
      it.source_type || 'manual',
      it.source_title || '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });
  return [headers.join(','), ...rows].join('\n');
}

export function exportItemsToTsv(items: VocabularyItem[]): string {
  const rows = items.map((it) => {
    const front = [it.term, it.ipa, it.pos ? `(${it.pos})` : ''].filter(Boolean).join(' ');
    const back = [
      it.meanings_vi.join(', '),
      it.definition_en,
      it.examples[0]?.en ? `Ex: ${it.examples[0].en}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    return `${escapeTsvCell(front)}\t${escapeTsvCell(back)}`;
  });
  return rows.join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Parses CSV line respecting quoted fields and escaped quotes ("").
 */
export function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export interface ParsedImportData {
  format: 'json_backup' | 'csv' | 'plain_text';
  items: VocabularyItem[];
  sets: VocabularySet[];
  setItems: VocabularySetItem[];
  progress: UserProgress[];
  logs: PracticeLog[];
}

export function parseImportContent(rawText: string, filename = ''): ParsedImportData {
  const text = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!text) throw new Error('Nội dung file rỗng.');
  const ext = filename.toLowerCase().split('.').pop();

  if (ext === 'json' || text.startsWith('{') || text.startsWith('[')) {
    const parsed = JSON.parse(text) as unknown;
    if (Array.isArray(parsed)) {
      const items = parsed
        .map((r) => (r && typeof r === 'object' ? normalizeRawVocabularyItem(r as Record<string, unknown>) : null))
        .filter((x): x is VocabularyItem => x !== null);
      return { format: 'json_backup', items, sets: [], setItems: [], progress: [], logs: [] };
    }
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Partial<LexiFlowBackupPayload>;
      const rawItems = Array.isArray(obj.items) ? obj.items : [];
      const items = rawItems
        .map((r) =>
          r && typeof r === 'object'
            ? normalizeRawVocabularyItem(r as unknown as Record<string, unknown>, { preserveId: true })
            : null
        )
        .filter((x): x is VocabularyItem => x !== null);
      return {
        format: 'json_backup',
        items,
        sets: Array.isArray(obj.sets) ? obj.sets : [],
        setItems: Array.isArray(obj.set_items) ? obj.set_items : [],
        progress: Array.isArray(obj.progress) ? obj.progress : [],
        logs: Array.isArray(obj.logs) ? obj.logs : [],
      };
    }
    throw new Error('Định dạng JSON backup không hợp lệ.');
  }

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const firstLine = lines[0] || '';
  const looksLikeCsv =
    ext === 'csv' ||
    (firstLine.includes(',') && /term|word|meaning/i.test(firstLine));

  if (looksLikeCsv) {
    const headers = parseCsvLine(firstLine).map((h) => h.toLowerCase().trim());
    const termIdx = headers.findIndex((h) => h === 'term' || h === 'word');
    const meaningIdx = headers.findIndex((h) => h === 'meanings_vi' || h === 'meaning' || h === 'vietnamese');
    const startRow = termIdx >= 0 ? 1 : 0;

    const items: VocabularyItem[] = [];
    for (let r = startRow; r < lines.length; r += 1) {
      const cols = parseCsvLine(lines[r]!);
      const col = (name: string) => {
        const idx = headers.indexOf(name);
        return idx >= 0 ? (cols[idx] || '').trim() : '';
      };
      const term = termIdx >= 0 ? (cols[termIdx] || '').trim() : (cols[0] || '').trim();
      if (!term) continue;
      const meaningStr = meaningIdx >= 0 ? (cols[meaningIdx] || '').trim() : (cols[1] || '').trim();
      const exEn = col('example_en');
      const exVi = col('example_vi');
      const norm = normalizeRawVocabularyItem({
        term,
        pos: col('pos'),
        ipa: col('ipa'),
        meanings_vi: meaningStr ? meaningStr.split(/[;|]/).map((s) => s.trim()).filter(Boolean) : ['(chưa có nghĩa)'],
        definition_en: col('definition_en'),
        collocations: col('collocations') ? col('collocations').split(/[;|]/).map((s) => s.trim()).filter(Boolean) : [],
        synonyms: col('synonyms') ? col('synonyms').split(/[;|]/).map((s) => s.trim()).filter(Boolean) : [],
        antonyms: col('antonyms') ? col('antonyms').split(/[;|]/).map((s) => s.trim()).filter(Boolean) : [],
        examples: exEn ? [{ en: exEn, vi: exVi, blank: term }] : [],
        tags: col('tags') ? col('tags').split(/[;|]/).map((s) => s.trim()).filter(Boolean) : [],
        difficulty: Number(col('difficulty')) || 3,
        source_title: col('source_title') || filename || 'CSV Import',
        source_type: 'manual',
      });
      if (norm) items.push(norm);
    }
    return { format: 'csv', items, sets: [], setItems: [], progress: [], logs: [] };
  }

  // Plain text word list (one term per line, or comma-separated)
  const rawTerms =
    lines.length === 1 && lines[0]!.includes(',')
      ? lines[0]!.split(',')
      : lines;

  const items: VocabularyItem[] = [];
  for (const rawTerm of rawTerms) {
    const cleaned = rawTerm.replace(/^[\d\-*•.\s]+/, '').trim();
    if (!cleaned) continue;
    // Allow "term - meaning" or "term: meaning" shorthand
    const splitMatch = cleaned.match(/^([A-Za-z0-9'’\-\s]+?)\s*(?:[-–—:|])\s*(.+)$/);
    const term = splitMatch ? splitMatch[1]!.trim() : cleaned;
    const meaning = splitMatch ? splitMatch[2]!.trim() : '';
    const norm = normalizeRawVocabularyItem({
      term,
      meanings_vi: meaning ? [meaning] : ['(chưa có nghĩa)'],
      source_type: 'manual',
      source_title: filename || 'Text Import',
    });
    if (norm) items.push(norm);
  }
  return { format: 'plain_text', items, sets: [], setItems: [], progress: [], logs: [] };
}
