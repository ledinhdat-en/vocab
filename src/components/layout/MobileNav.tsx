import { NavLink } from 'react-router-dom';
import { NAV_ITEMS } from './Sidebar';
import { useAppStore } from '@/stores/app.store';
import { LearningEngine } from '@/features/practice/LearningEngine';
import { useI18n } from '@/core/i18n/useI18n';

export function MobileBottomNav() {
  const items = useAppStore((s) => s.items);
  const progressMap = useAppStore((s) => s.progressMap);
  const dueCount = LearningEngine.getDueItems(items, progressMap).length;
  const { t } = useI18n();

  return (
    <nav
      aria-label={t.palette.navigation}
      className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-surface/95 backdrop-blur-md border-t border-border pb-safe"
    >
      <div className="grid grid-cols-5 h-16 px-1.5">
        {NAV_ITEMS.map(({ to, key, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `relative flex flex-col items-center justify-center gap-1 min-h-[48px] rounded-[12px] my-1 text-[11px] font-medium transition-ui active:scale-95 ${
                isActive
                  ? 'text-primary bg-primary-soft/60'
                  : 'text-text-secondary hover:text-text-primary'
              }`
            }
          >
            <span className="relative">
              <Icon className="w-[18px] h-[18px]" />
              {to === '/practice' && dueCount > 0 ? (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-primary text-primary-foreground text-[9px] font-bold flex items-center justify-center leading-none">
                  {dueCount > 99 ? '99+' : dueCount}
                </span>
              ) : null}
            </span>
            <span className="truncate leading-none">
              <span className="sm:hidden">{t.navShort[key]}</span>
              <span className="hidden sm:inline">{t.nav[key]}</span>
            </span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
