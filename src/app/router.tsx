import { lazy, Suspense } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { LoadingState } from '@/components/common/States';
import { CommandPalette } from '@/components/common/CommandPalette';
import { QuickAddModal } from '@/components/common/QuickAddModal';
import { ToastViewport } from '@/components/ui/Toast';
import { WordDetailDrawer } from '@/features/vocabulary/WordDetailDrawer';

// Route-level code splitting for fast initial load (PRD §39.1)
const OverviewPage = lazy(() =>
  import('@/features/dashboard/OverviewPage').then((m) => ({ default: m.OverviewPage }))
);
const PracticePage = lazy(() =>
  import('@/features/practice/PracticePage').then((m) => ({ default: m.PracticePage }))
);
const VocabularyPage = lazy(() =>
  import('@/features/vocabulary/VocabularyPage').then((m) => ({ default: m.VocabularyPage }))
);
const AIStudioPage = lazy(() =>
  import('@/features/ai-studio/AIStudioPage').then((m) => ({ default: m.AIStudioPage }))
);
const SettingsPage = lazy(() =>
  import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);

export function AppRouter() {
  return (
    <HashRouter>
      <AppShell>
        <Suspense fallback={<LoadingState />}>
          <Routes>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/practice" element={<PracticePage />} />
            <Route path="/vocabulary" element={<VocabularyPage />} />
            <Route path="/ai-studio" element={<AIStudioPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </AppShell>
      <CommandPalette />
      <QuickAddModal />
      <WordDetailDrawer />
      <ToastViewport />
    </HashRouter>
  );
}
