import type { ReactNode } from 'react';
import { Button } from '@/components/ui/Button';

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6 bg-surface border border-border rounded-card">
      <div className="w-10 h-10 rounded-[10px] bg-surface-secondary text-text-secondary flex items-center justify-center mb-3">
        {icon}
      </div>
      <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
      <p className="text-xs text-text-secondary max-w-sm mt-1 leading-relaxed">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function LoadingState({ label = 'Đang tải dữ liệu...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-text-secondary gap-3">
      <div className="w-6 h-6 border-2 border-border border-t-primary rounded-full animate-spin" />
      <span className="text-xs font-medium">{label}</span>
    </div>
  );
}

export function ErrorState({
  title = 'Đã xảy ra lỗi',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="p-6 bg-danger-soft border border-danger/30 rounded-card text-center space-y-2">
      <h3 className="text-sm font-semibold text-danger">{title}</h3>
      <p className="text-xs text-text-primary/80">{message}</p>
      {onRetry ? (
        <Button size="sm" variant="outline" onClick={onRetry} className="mt-2">
          Thử lại
        </Button>
      ) : null}
    </div>
  );
}
