/**
 * Parses .txt, .srt, and .vtt transcript/subtitle files into clean readable text
 * while preserving sentence boundaries for AI extraction (PRD §10.5).
 */
export function parseTranscriptText(raw: string, filename = ''): {
  text: string;
  format: 'txt' | 'srt' | 'vtt';
  lineCount: number;
} {
  const ext = filename.toLowerCase().split('.').pop();
  const normalized = String(raw || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

  const isVtt = ext === 'vtt' || /^WEBVTT\b/m.test(normalized.slice(0, 200));
  const isSrt =
    ext === 'srt' ||
    (!isVtt && /^\d+\s*\n\d{2}:\d{2}:\d{2},\d{3}\s*-->\s*\d{2}:\d{2}:\d{2},\d{3}/m.test(normalized));

  const format: 'txt' | 'srt' | 'vtt' = isVtt ? 'vtt' : isSrt ? 'srt' : 'txt';

  if (format === 'txt') {
    const lines = normalized
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    return { text: lines.join('\n'), format, lineCount: lines.length };
  }

  const lines = normalized.split('\n');
  const cleaned: string[] = [];
  let lastLine = '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (format === 'vtt' && (/^WEBVTT/i.test(line) || /^NOTE\b/i.test(line) || /^STYLE\b/i.test(line))) {
      continue;
    }
    // Cue index numbers
    if (/^\d+$/.test(line)) continue;
    // Timestamps
    if (/-->/.test(line) && /\d{2}:\d{2}/.test(line)) continue;
    // Strip WebVTT/HTML inline tags (e.g. <c>, <i>, <00:00:01.000>)
    const stripped = line
      .replace(/<[^>]+>/g, '')
      .replace(/\{[^}]+\}/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/\s+/g, ' ')
      .trim();
    if (!stripped) continue;
    // Deduplicate rolling YouTube caption repeats
    if (stripped === lastLine) continue;
    cleaned.push(stripped);
    lastLine = stripped;
  }

  return {
    text: cleaned.join(' ').replace(/\s+([.,!?;:])/g, '$1').trim(),
    format,
    lineCount: cleaned.length,
  };
}
