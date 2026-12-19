import { Cloud, CloudOff, Loader2, AlertTriangle, Check } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '@/stores/app.store';
import { useUIStore } from '@/stores/ui.store';
import { useI18n } from '@/core/i18n/useI18n';

export function SyncStatusBadge() {
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const isOnline = useAppStore((s) => s.isOnline);
  const syncState = useAppStore((s) => s.syncState);
  const retrySync = useAppStore((s) => s.retrySync);
  const pushToast = useUIStore((s) => s.pushToast);
  const { t } = useI18n();

  let label: string = t.sync.local;
  let dotClass = 'bg-text-secondary';
  let icon = <CloudOff className="w-3.5 h-3.5 text-text-secondary" />;

  if (!isOnline) {
    label = t.sync.offline;
    dotClass = 'bg-warning';
    icon = <CloudOff className="w-3.5 h-3.5 text-warning" />;
  } else if (!user) {
    label = t.sync.local;
    dotClass = 'bg-text-secondary';
  } else if (syncState.status === 'syncing') {
    label = t.sync.syncing;
    dotClass = 'bg-primary';
    icon = <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" />;
  } else if (syncState.status === 'error') {
    label = t.sync.error;
    dotClass = 'bg-danger';
    icon = <AlertTriangle className="w-3.5 h-3.5 text-danger" />;
  } else if (syncState.status === 'pending' || syncState.pendingCount > 0) {
    label = `${t.sync.pending} (${syncState.pendingCount})`;
    dotClass = 'bg-warning';
    icon = <Cloud className="w-3.5 h-3.5 text-warning" />;
  } else if (syncState.status === 'synced') {
    label = t.sync.synced;
    dotClass = 'bg-success';
    icon = <Check className="w-3.5 h-3.5 text-success" />;
  }

  const handleClick = () => {
    if (syncState.status === 'error' && user && isOnline) {
      void retrySync().then((res) => {
        if (res.ok) pushToast(t.sync.synced, 'success');
        else pushToast(res.error || t.sync.error, 'error');
      });
      return;
    }
    navigate('/settings?tab=account');
  };

  return (
    <button
      onClick={handleClick}
      title={syncState.lastError || label}
      className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full bg-surface-secondary border border-border text-xs font-medium text-text-secondary hover:text-text-primary transition-ui"
    >
      <span className={`w-1.5 h-1.5 rounded-full ${dotClass}`} />
      <span className="hidden sm:inline">{label}</span>
      <span className="sm:hidden">{icon}</span>
    </button>
  );
}
