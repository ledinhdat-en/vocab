import { NavLink } from 'react-router-dom';
import { LayoutDashboard, Dumbbell, BookOpen, Sparkles, Settings, X } from 'lucide-react';
import { APP_CONFIG } from '@/app/app-config';
import { useAppStore } from '@/stores/app.store';
import { LearningEngine } from '@/features/practice/LearningEngine';
import { useI18n } from '@/core/i18n/useI18n';

export const NAV_ITEMS = [
  { to: '/', key: 'overview', icon: LayoutDashboard, end: true },
  { to: '/practice', key: 'practice', icon: Dumbbell, end: false },
  { to: '/vocabulary', key: 'vocabulary', icon: BookOpen, end: false },
  { to: '/ai-studio', key: 'aiStudio', icon: Sparkles, end: false },
  { to: '/settings', key: 'settings', icon: Settings, end: false },
] as const;

export function Sidebar({ onCloseMobile }: { onCloseMobile?: () => void }) {
  const items = useAppStore((s) => s.items);
  const progressMap = useAppStore((s) => s.progressMap);
  const dueCount = LearningEngine.getDueItems(items, progressMap).length;
  const { t } = useI18n();

  return (
    <aside className="flex flex-col h-full w-[232px] bg-surface border-r border-border select-none">
      {/* Brand */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-border shrink-0">
        <NavLink to="/" onClick={onCloseMobile} className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-[9px] bg-primary text-primary-foreground flex items-center justify-center font-bold text-sm">
            L
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold tracking-tight text-text-primary">
              {APP_CONFIG.appName}
            </div>
            <div className="text-[11px] text-text-secondary">{t.brandSubtitle}</div>
          </div>
        </NavLink>
        {onCloseMobile ? (
          <button
            onClick={onCloseMobile}
            aria-label={t.common.menuClose}
            className="p-1.5 rounded-[8px] text-text-secondary hover:text-text-primary hover:bg-surface-secondary"
          >
            <X className="w-4 h-4" />
          </button>
        ) : null}
      </div>

      {/* Navigation */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label={t.palette.navigation}>
        {NAV_ITEMS.map(({ to, key, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={onCloseMobile}
            className={({ isActive }) =>
              `flex items-center justify-between gap-2.5 h-9 px-3 rounded-[9px] text-sm font-medium transition-ui ${
                isActive
                  ? 'bg-primary-soft text-primary'
                  : 'text-text-secondary hover:text-text-primary hover:bg-surface-secondary'
              }`
            }
          >
            <span className="flex items-center gap-2.5">
              <Icon className="w-4 h-4 shrink-0" />
              <span>{t.nav[key]}</span>
            </span>
            {to === '/practice' && dueCount > 0 ? (
              <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-surface text-text-secondary border border-border">
                {dueCount}
              </span>
            ) : null}
          </NavLink>
        ))}
      </nav>

      {/* Footer Info (no version clutter) */}
      <div className="p-3 border-t border-border text-[11px] text-text-secondary">
        <div className="flex items-center justify-between px-2">
          <span>{t.shell.personalVocab}</span>
          <span className="font-mono text-text-primary font-medium">{items.length}</span>
        </div>
      </div>
    </aside>
  );
}
