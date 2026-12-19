import * as ProgressPrimitive from '@radix-ui/react-progress';

export function ProgressBar({
  value,
  tone = 'primary',
  height = 'h-2',
  className = '',
}: {
  value: number;
  tone?: 'primary' | 'success' | 'warning' | 'danger';
  height?: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Number(value) || 0));
  const fillColor =
    tone === 'success'
      ? 'bg-success'
      : tone === 'warning'
        ? 'bg-warning'
        : tone === 'danger'
          ? 'bg-danger'
          : 'bg-primary';

  return (
    <ProgressPrimitive.Root
      value={clamped}
      className={`relative w-full ${height} overflow-hidden rounded-full bg-surface-secondary ${className}`}
    >
      <ProgressPrimitive.Indicator
        className={`h-full transition-all duration-200 ${fillColor}`}
        style={{ width: `${clamped}%` }}
      />
    </ProgressPrimitive.Root>
  );
}
