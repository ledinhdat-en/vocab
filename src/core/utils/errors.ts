export class AppError extends Error {
  readonly code: string;
  readonly httpStatus?: number;
  readonly recoverable: boolean;

  constructor(
    message: string,
    opts?: { code?: string; httpStatus?: number; recoverable?: boolean; cause?: unknown }
  ) {
    super(message, opts?.cause ? { cause: opts.cause } : undefined);
    this.name = 'AppError';
    this.code = opts?.code || 'APP_ERROR';
    this.httpStatus = opts?.httpStatus;
    this.recoverable = opts?.recoverable ?? true;
  }
}

export function getErrorMessage(err: unknown, fallback = 'Đã xảy ra lỗi không xác định.'): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim()) return err;
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) return msg;
  }
  return fallback;
}

export function isSchemaMissingError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg = getErrorMessage(err, '');
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    code === '42703' ||
    /schema cache|relation .* does not exist|column .* does not exist/i.test(msg)
  );
}

export function isAuthError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status =
    'httpStatus' in err
      ? Number((err as { httpStatus?: unknown }).httpStatus)
      : 'status' in err
        ? Number((err as { status?: unknown }).status)
        : 0;
  const msg = getErrorMessage(err, '');
  return status === 401 || /jwt expired|invalid token|not authenticated/i.test(msg);
}

export function redactSecrets(text: string): string {
  return String(text || '')
    .replace(/AIza[0-9A-Za-z\-_]{16,}/g, '[REDACTED_GEMINI_KEY]')
    .replace(/AQ\.[0-9A-Za-z\-_]{12,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[0-9A-Za-z\-_\.]{16,}/gi, 'Bearer [REDACTED_TOKEN]');
}
