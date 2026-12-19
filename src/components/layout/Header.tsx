import { Moon, Plus, Search, Sun, User } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { SyncStatusBadge } from '@/components/common/SyncStatusBadge';
import { useAppStore } from '@/stores/app.store';
import { useUIStore } from '@/stores/ui.store';
import { useI18n } from '@/core/i18n/useI18n';

export function Header() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const settings = useAppStore((s) => s.settings);
  const updateSetting = useAppStore((s) => s.updateSetting);
  const user = useAppStore((s) => s.user);
  const getUsername = useAppStore((s) => s.getUsername);
  const { t } = useI18n();

  const openQuickAdd = useUIStore((s) => s.openQuickAdd);
  const setCommandPaletteOpen = useUIStore((s) => s.setCommandPaletteOpen);

  const pageTitle = pathname.startsWith('/practice')
    ? t.nav.practice
    : pathname.startsWith('/vocabulary')
      ? t.nav.vocabulary
      : pathname.startsWith('/ai-studio')
        ? t.nav.aiStudio
        : pathname.startsWith('/settings')
          ? t.nav.settings
          : t.nav.overview;

  const isDark =
    settings.theme === 'dark' ||
    (settings.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const toggleTheme = () => {
    updateSetting('theme', isDark ? 'light' : 'dark');
  };

  return (
    <header className="sticky top-0 z-30 bg-bg/92 backdrop-blur-md border-b border-border pt-safe">
      <div className="h-14 sm:h-16 px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={() => navigate('/')}
            aria-label={t.nav.overview}
            className="lg:hidden w-8 h-8 rounded-[9px] bg-primary text-primary-foreground flex items-center justify-center font-bold text-sm shrink-0 active:scale-95 transition-ui"
          >
            L
          </button>
          <h1 className="text-[15px] sm:text-base font-semibold tracking-tight text-text-primary truncate">
            {pageTitle}
          </h1>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            onClick={() => setCommandPaletteOpen(true)}
            className="hidden sm:flex items-center gap-2 h-8 px-3 rounded-[9px] bg-surface border border-border text-xs text-text-secondary hover:text-text-primary hover:border-primary/50 transition-ui min-w-[180px]"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="flex-1 text-left">{t.common.search}</span>
            <kbd className="px-1.5 py-0.5 rounded bg-surface-secondary text-[10px] font-mono">
              Ctrl K
            </kbd>
          </button>

          <Button
            size="icon"
            variant="ghost"
            className="sm:hidden h-9 w-9"
            onClick={() => setCommandPaletteOpen(true)}
            aria-label={t.common.search}
          >
            <Search className="w-[18px] h-[18px]" />
          </Button>

          <Button
            size="sm"
            variant="primary"
            className="h-9 sm:h-8 px-2.5 sm:px-3"
            onClick={() => openQuickAdd()}
            aria-label={t.common.addWord}
          >
            <Plus className="w-4 h-4" />
            <span className="hidden md:inline">{t.common.addWord}</span>
          </Button>

          <SyncStatusBadge />

          <Button
            size="icon"
            variant="ghost"
            className="h-9 w-9"
            onClick={toggleTheme}
            aria-label={t.common.toggleTheme}
          >
            {isDark ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
          </Button>

          <button
            onClick={() => navigate('/settings?tab=account')}
            title={user ? `@${getUsername()}` : t.common.account}
            aria-label={t.common.account}
            className="w-9 h-9 sm:w-8 sm:h-8 rounded-full bg-surface-secondary border border-border flex items-center justify-center text-xs font-semibold text-text-primary hover:border-primary/60 transition-ui shrink-0 active:scale-95"
          >
            {user ? (
              getUsername().slice(0, 1).toUpperCase() || <User className="w-4 h-4" />
            ) : (
              <User className="w-4 h-4 text-text-secondary" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
