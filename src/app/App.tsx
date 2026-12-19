import { useEffect } from 'react';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { ErrorState, LoadingState } from '@/components/common/States';
import { useAppStore } from '@/stores/app.store';
import { useI18n } from '@/core/i18n/useI18n';
import { AppProviders } from './providers';
import { AppRouter } from './router';

export function App() {
  const initialized = useAppStore((s) => s.initialized);
  const initError = useAppStore((s) => s.initError);
  const init = useAppStore((s) => s.init);
  const { t } = useI18n();

  useEffect(() => {
    void init();
  }, [init]);

  return (
    <ErrorBoundary>
      <AppProviders>
        {!initialized ? (
          <div className="min-h-screen flex items-center justify-center bg-bg">
            <LoadingState label={t.shell.loadingApp} />
          </div>
        ) : initError ? (
          <div className="min-h-screen flex items-center justify-center bg-bg p-6">
            <div className="max-w-md w-full">
              <ErrorState
                title={t.shell.initErrorTitle}
                message={initError}
                onRetry={() => void init()}
              />
            </div>
          </div>
        ) : (
          <AppRouter />
        )}
      </AppProviders>
    </ErrorBoundary>
  );
}
