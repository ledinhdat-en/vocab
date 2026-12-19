import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Plus,
  Dumbbell,
  BookOpen,
  Folder,
  Sparkles,
  Settings,
  LayoutDashboard,
  CornerDownLeft,
  X,
} from 'lucide-react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useUIStore } from '@/stores/ui.store';
import { useAppStore } from '@/stores/app.store';
import { usePracticeStore } from '@/stores/practice.store';
import { searchEverywhere } from '@/core/services/VocabularyService';
import { useI18n } from '@/core/i18n/useI18n';

export function CommandPalette() {
  const open = useUIStore((s) => s.commandPaletteOpen);
  const setOpen = useUIStore((s) => s.setCommandPaletteOpen);
  const openQuickAdd = useUIStore((s) => s.openQuickAdd);
  const openWordDetail = useUIStore((s) => s.openWordDetail);
  const pushToast = useUIStore((s) => s.pushToast);

  const items = useAppStore((s) => s.items);
  const sets = useAppStore((s) => s.sets);
  const startNew = usePracticeStore((s) => s.startNew);
  const navigate = useNavigate();
  const { t } = useI18n();

  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const results = useMemo(() => searchEverywhere(query, items, sets), [query, items, sets]);

  const runAndClose = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-black/45 backdrop-blur-[2px]" />
        <div className="fixed inset-0 z-[60] flex items-start justify-center pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-[12vh] px-3 sm:px-4 pointer-events-none">
          <DialogPrimitive.Content
            aria-label={t.common.search}
            className="pointer-events-auto w-full max-w-xl bg-surface text-text-primary border border-border rounded-modal shadow-elevated overflow-hidden animate-fade-in"
          >
            <div className="flex items-center gap-2.5 px-3.5 sm:px-4 h-12 border-b border-border">
              <Search className="w-4 h-4 text-text-secondary shrink-0" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.palette.placeholder}
                className="flex-1 bg-transparent text-sm focus:outline-none placeholder:text-text-secondary/70"
              />
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-surface-secondary text-[10px] font-mono text-text-secondary">
                ESC
              </kbd>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t.palette.closeAria}
                className="sm:hidden p-1.5 rounded-[8px] text-text-secondary hover:text-text-primary hover:bg-surface-secondary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[58vh] overflow-y-auto p-2 space-y-3">
              {query.trim() === '' ? (
                <>
                  <div className="px-2 py-1 text-[11px] font-medium text-text-secondary uppercase tracking-wider">
                    {t.palette.quickActions}
                  </div>
                  <div className="space-y-0.5">
                    <PaletteRow
                      icon={<Plus className="w-4 h-4 text-primary" />}
                      label={t.palette.quickAdd}
                      hint={t.common.addWord}
                      onClick={() => runAndClose(() => openQuickAdd())}
                    />
                    <PaletteRow
                      icon={<Dumbbell className="w-4 h-4 text-success" />}
                      label={t.palette.startAdaptive}
                      hint={t.nav.practice}
                      onClick={() =>
                        runAndClose(() => {
                          const ok = startNew({ modeOverride: null });
                          if (ok) navigate('/practice');
                          else pushToast(t.overview.emptyTitle, 'info');
                        })
                      }
                    />
                  </div>
                  <div className="px-2 py-1 text-[11px] font-medium text-text-secondary uppercase tracking-wider">
                    {t.palette.navigation}
                  </div>
                  <div className="space-y-0.5">
                    <PaletteRow icon={<LayoutDashboard className="w-4 h-4" />} label={t.nav.overview} onClick={() => runAndClose(() => navigate('/'))} />
                    <PaletteRow icon={<Dumbbell className="w-4 h-4" />} label={t.nav.practice} onClick={() => runAndClose(() => navigate('/practice'))} />
                    <PaletteRow icon={<BookOpen className="w-4 h-4" />} label={t.nav.vocabulary} onClick={() => runAndClose(() => navigate('/vocabulary'))} />
                    <PaletteRow icon={<Sparkles className="w-4 h-4" />} label={t.nav.aiStudio} onClick={() => runAndClose(() => navigate('/ai-studio'))} />
                    <PaletteRow icon={<Settings className="w-4 h-4" />} label={t.nav.settings} onClick={() => runAndClose(() => navigate('/settings'))} />
                  </div>
                </>
              ) : (
                <>
                  {results.items.length === 0 &&
                  results.collocations.length === 0 &&
                  results.collections.length === 0 ? (
                    <div className="py-8 text-center space-y-3">
                      <p className="text-xs text-text-secondary">
                        {t.palette.noResults} &ldquo;{query}&rdquo;.
                      </p>
                      <button
                        onClick={() => runAndClose(() => openQuickAdd(query.trim()))}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-primary text-primary-foreground text-xs font-medium"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {t.palette.addThisTerm} &ldquo;{query.trim()}&rdquo;
                      </button>
                    </div>
                  ) : null}

                  {results.items.length > 0 ? (
                    <div>
                      <div className="px-2 py-1 text-[11px] font-medium text-text-secondary uppercase tracking-wider">
                        {t.palette.vocabGroup} ({results.items.length})
                      </div>
                      {results.items.slice(0, 8).map((item) => (
                        <PaletteRow
                          key={item.id}
                          icon={<BookOpen className="w-4 h-4 text-primary" />}
                          label={item.term}
                          hint={item.meanings_vi.join(', ')}
                          onClick={() => runAndClose(() => openWordDetail(item.id))}
                        />
                      ))}
                    </div>
                  ) : null}

                  {results.collocations.length > 0 ? (
                    <div>
                      <div className="px-2 py-1 text-[11px] font-medium text-text-secondary uppercase tracking-wider">
                        {t.palette.collocGroup} ({results.collocations.length})
                      </div>
                      {results.collocations.slice(0, 6).map((c, idx) => (
                        <PaletteRow
                          key={`${c.item.id}-${idx}`}
                          icon={<CornerDownLeft className="w-4 h-4 text-text-secondary" />}
                          label={c.phrase}
                          hint={c.item.term}
                          onClick={() => runAndClose(() => openWordDetail(c.item.id))}
                        />
                      ))}
                    </div>
                  ) : null}

                  {results.collections.length > 0 ? (
                    <div>
                      <div className="px-2 py-1 text-[11px] font-medium text-text-secondary uppercase tracking-wider">
                        {t.palette.collectionsGroup} ({results.collections.length})
                      </div>
                      {results.collections.slice(0, 5).map((col) => (
                        <PaletteRow
                          key={col.id}
                          icon={<Folder className="w-4 h-4 text-warning" />}
                          label={col.title}
                          hint={col.source}
                          onClick={() => runAndClose(() => navigate(`/vocabulary?collection=${col.id}`))}
                        />
                      ))}
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </DialogPrimitive.Content>
        </div>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function PaletteRow({
  icon,
  label,
  hint,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  hint?: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3 px-3 py-2 rounded-[9px] text-left hover:bg-surface-secondary transition-ui"
    >
      <span className="shrink-0 text-text-secondary">{icon}</span>
      <span className="text-sm font-medium text-text-primary truncate">{label}</span>
      {hint ? (
        <span className="ml-auto text-xs text-text-secondary truncate max-w-[45%]">{hint}</span>
      ) : null}
    </button>
  );
}
