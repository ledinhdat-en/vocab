import { type ReactNode, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { RefreshCw, WifiOff } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { MobileBottomNav } from './MobileNav';
import { useUIStore } from '@/stores/ui.store';
import { useAppStore } from '@/stores/app.store';
import { usePracticeStore } from '@/stores/practice.store';
import { useI18n } from '@/core/i18n/useI18n';
import { Button } from '@/components/ui/Button';

export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const mobileNavOpen = useUIStore((s) => s.mobileNavOpen);
  const setMobileNavOpen = useUIStore((s) => s.setMobileNavOpen);
  const setCommandPaletteOpen = useUIStore((s) => s.setCommandPaletteOpen);
  const swUpdateReady = useUIStore((s) => s.swUpdateReady);
  const isOnline = useAppStore((s) => s.isOnline);
  const storageHealthy = useAppStore((s) => s.storageHealthy);
  const practicePhase = usePracticeStore((s) => s.phase);
  const { t } = useI18n();

  const isZenPractice = pathname.startsWith('/practice') && practicePhase !== 'idle';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!useUIStore.getState().commandPaletteOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCommandPaletteOpen]);

  if (isZenPractice) {
    return (
      <div className="min-h-screen bg-bg text-text-primary flex flex-col">
        {children}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-bg text-text-primary">
      <div className="hidden lg:block sticky top-0 h-screen shrink-0">
        <Sidebar />
      </div>

      {mobileNavOpen ? (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/45" onClick={() => setMobileNavOpen(false)} />
          <div className="relative z-10 h-full animate-fade-in">
            <Sidebar onCloseMobile={() => setMobileNavOpen(false)} />
          </div>
        </div>
      ) : null}

      <div className="flex-1 min-w-0 flex flex-col">
        <Header />

        {!storageHealthy ? (
          <div className="bg-danger-soft border-b border-danger/25 px-4 py-2 text-xs text-danger font-medium">
            {t.shell.storageWarning}
          </div>
        ) : null}

        {!isOnline ? (
          <div className="bg-warning-soft border-b border-warning/25 px-4 py-1.5 text-xs text-warning flex items-center gap-2 font-medium">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>{t.shell.offlineBanner}</span>
          </div>
        ) : null}

        {swUpdateReady ? (
          <div className="bg-primary-soft border-b border-primary/25 px-4 py-2 text-xs text-text-primary flex items-center justify-between gap-2">
            <span className="font-medium">{t.shell.updateReady}</span>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
                  navigator.serviceWorker.getRegistration().then((reg) => {
                    reg?.waiting?.postMessage({ type: 'SKIP_WAITING' });
                  });
                }
                window.location.reload();
              }}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {t.shell.updateNow}
            </Button>
          </div>
        ) : null}

        <main className="flex-1 min-w-0">{children}</main>
      </div>

      <MobileBottomNav />
    </div>
  );
}
