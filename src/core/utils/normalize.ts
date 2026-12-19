export function normalizeAnswer(str: string): string {
  return String(str || '')
    .trim()
    .toLowerCase()
    .replace(/[’'`]/g, "'")
    .replace(/[^a-z0-9'\-\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeVietnamese(str: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function slugify(str: string): string {
  const base = String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return base || `item_${Math.random().toString(36).slice(2, 8)}`;
}

export function usernameToEmail(rawUser: string): string {
  const raw = String(rawUser || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw.includes('@')) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) ? raw : '';
  }
  const cleaned = raw.replace(/[^a-z0-9._-]/g, '');
  if (cleaned.length < 3) return '';
  return `${cleaned}@lexiflow.local`;
}

/**
 * Generates canonical spelling variant key for US/UK English duplicate detection
 * without deleting or silently merging either spelling (PRD §12).
 */
export function canonicalSpellingKey(term: string): string {
  const norm = normalizeAnswer(term);
  return norm
    .replace(/ise\b/g, 'ize')
    .replace(/ising\b/g, 'izing')
    .replace(/ised\b/g, 'ized')
    .replace(/isation\b/g, 'ization')
    .replace(/yse\b/g, 'yze')
    .replace(/ourable\b/g, 'orable')
    .replace(/oural\b/g, 'oral')
    .replace(/ourful\b/g, 'orful')
    .replace(/our\b/g, 'or')
    .replace(/re\b/g, 'er')
    .replace(/ogue\b/g, 'og')
    .replace(/lling\b/g, 'ling')
    .replace(/lled\b/g, 'led');
}

export function isValidHttpUrl(url: string): boolean {
  if (!url) return false;
  if (url.length > 2048) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function hashString(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) + hash) ^ input.charCodeAt(i);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
