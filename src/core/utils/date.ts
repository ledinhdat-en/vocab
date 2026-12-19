export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.ceil(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}:${String(rem).padStart(2, '0')}` : `${rem}s`;
}

export function todayKey(dateObj: Date = new Date()): string {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatRelativeDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '—';
  const diffMs = ts - Date.now();
  const absMin = Math.round(Math.abs(diffMs) / 60000);
  if (absMin < 1) return diffMs >= 0 ? 'ngay bây giờ' : 'vừa xong';
  if (absMin < 60) return diffMs >= 0 ? `sau ${absMin} phút` : `${absMin} phút trước`;
  const absHrs = Math.round(absMin / 60);
  if (absHrs < 24) return diffMs >= 0 ? `sau ${absHrs} giờ` : `${absHrs} giờ trước`;
  const absDays = Math.round(absHrs / 24);
  if (absDays < 30) return diffMs >= 0 ? `sau ${absDays} ngày` : `${absDays} ngày trước`;
  return new Date(ts).toLocaleDateString('vi-VN');
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function greetingForHour(hour: number = new Date().getHours()): string {
  if (hour < 12) return 'Chào buổi sáng';
  if (hour < 18) return 'Chào buổi chiều';
  return 'Chào buổi tối';
}
