import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Search,
  Plus,
  Volume2,
  Pencil,
  Trash2,
  Download,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  SlidersHorizontal,
} from 'lucide-react';
import { PageContainer } from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { ProgressBar } from '@/components/ui/Progress';
import { EmptyState } from '@/components/common/States';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { useAppStore } from '@/stores/app.store';
import { useUIStore } from '@/stores/ui.store';
import { AudioEngine } from '@/features/practice/AudioEngine';
import {
  EXPRESSION_TYPES,
  inferExpressionType,
  type ExpressionType,
} from '@/core/domain/vocabulary';
import { normalizeVietnamese } from '@/core/utils/normalize';
import { getItemIdsForSet } from '@/core/services/VocabularyService';
import {
  CEFR_LEVELS,
  TOPIC_IDS,
  isSmartFilter,
  matchesSmartFilter,
  type CefrLevel,
  type TopicId,
} from '@/core/services/SmartCategoryService';
import { CollectionsTab } from './CollectionsTab';
import { CommunityTab } from './CommunityTab';
import { ImportExportModal } from './ImportExportModal';
import { useI18n } from '@/core/i18n/useI18n';

type VocabTab = 'mine' | 'collections' | 'community';
type SortKey = 'newest' | 'alpha' | 'mastery_asc' | 'mastery_desc' | 'difficulty_desc';

const PAGE_SIZE = 30;

export function VocabularyPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<VocabTab>(
    (searchParams.get('tab') as VocabTab) || 'mine'
  );
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [posFilter, setPosFilter] = useState('all');
  const [collectionFilter, setCollectionFilter] = useState(searchParams.get('collection') || 'all');
  const [sortBy, setSortBy] = useState<SortKey>('newest');
  const [page, setPage] = useState(1);
  const [importExportOpen, setImportExportOpen] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const items = useAppStore((s) => s.items);
  const sets = useAppStore((s) => s.sets);
  const setLinks = useAppStore((s) => s.setLinks);
  const progressMap = useAppStore((s) => s.progressMap);
  const settings = useAppStore((s) => s.settings);
  const deleteItem = useAppStore((s) => s.deleteItem);

  const openQuickAdd = useUIStore((s) => s.openQuickAdd);
  const openWordDetail = useUIStore((s) => s.openWordDetail);
  const pushToast = useUIStore((s) => s.pushToast);
  const { t } = useI18n();

  useEffect(() => {
    const col = searchParams.get('collection');
    if (col) {
      setCollectionFilter(col);
      setTab('mine');
    }
  }, [searchParams]);

  // Debounced search for performance on large vocabularies
  useEffect(() => {
    const id = setTimeout(() => {
      setDebouncedQuery(query);
      setPage(1);
    }, 120);
    return () => clearTimeout(id);
  }, [query]);

  const counts = useMemo(() => {
    let n = 0;
    let l = 0;
    let k = 0;
    let due = 0;
    const now = Date.now();
    for (const it of items) {
      const p = progressMap[it.id];
      const st = p?.status || 'new';
      if (st === 'new') n += 1;
      else if (st === 'learning') l += 1;
      else k += 1;
      if (!p || st === 'new' || p.needs_review || new Date(p.next_review).getTime() <= now) {
        due += 1;
      }
    }
    return { total: items.length, newCount: n, learning: l, known: k, due };
  }, [items, progressMap]);

  const filtered = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    const qVi = normalizeVietnamese(debouncedQuery);
    const useSmart = isSmartFilter(collectionFilter);
    const colIds =
      collectionFilter !== 'all' && !useSmart
        ? getItemIdsForSet(collectionFilter, setLinks)
        : null;

    const list = items.filter((item) => {
      if (useSmart && !matchesSmartFilter(item, collectionFilter)) return false;
      if (colIds && !colIds.has(item.id)) return false;
      const p = progressMap[item.id];
      const st = p?.status || 'new';
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (posFilter !== 'all' && item.pos.toLowerCase() !== posFilter) return false;
      if (q) {
        const hay = [
          item.term,
          ...item.meanings_vi,
          item.definition_en,
          ...item.collocations,
          ...item.synonyms,
          ...item.tags,
        ]
          .join(' ')
          .toLowerCase();
        const viHay = normalizeVietnamese(item.meanings_vi.join(' '));
        if (!hay.includes(q) && !(qVi && viHay.includes(qVi))) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'alpha') return a.term.localeCompare(b.term);
      if (sortBy === 'mastery_asc') return (progressMap[a.id]?.mastery ?? 0) - (progressMap[b.id]?.mastery ?? 0);
      if (sortBy === 'mastery_desc') return (progressMap[b.id]?.mastery ?? 0) - (progressMap[a.id]?.mastery ?? 0);
      if (sortBy === 'difficulty_desc') return b.difficulty - a.difficulty;
      return b.created_at.localeCompare(a.created_at);
    });
    return list;
  }, [items, progressMap, debouncedQuery, statusFilter, posFilter, collectionFilter, setLinks, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const uniquePos = useMemo(() => {
    const s = new Set<string>();
    items.forEach((i) => {
      if (i.pos.trim()) s.add(i.pos.trim().toLowerCase());
    });
    return Array.from(s).sort();
  }, [items]);

  const activeFilterLabel = useMemo(() => {
    if (collectionFilter === 'all') return null;
    if (collectionFilter.startsWith('cefr:')) {
      const lvl = collectionFilter.slice(5) as CefrLevel;
      return `${lvl} · ${t.vocabulary.cefrLabels[lvl]}`;
    }
    if (collectionFilter.startsWith('topic:')) {
      const topic = collectionFilter.slice(6) as TopicId;
      return t.vocabulary.topicLabels[topic];
    }
    if (collectionFilter.startsWith('expr:')) {
      const expr = collectionFilter.slice(5) as ExpressionType;
      return t.vocabulary.expressionTypes[expr] || expr;
    }
    if (collectionFilter === 'type:phrases') return t.vocabulary.phrasesLabel;
    return sets.find((s) => s.id === collectionFilter)?.title || null;
  }, [collectionFilter, sets, t]);

  const switchTab = (next: VocabTab) => {
    setTab(next);
    setSearchParams({ tab: next });
  };

  return (
    <PageContainer className="space-y-5">
      {/* Sub-tabs + top actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border pb-px">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 sm:mx-0 sm:px-0">
          {(
            [
              { id: 'mine', label: `${t.vocabulary.tabs.mine} (${items.length})` },
              { id: 'collections', label: t.vocabulary.tabs.collections },
              { id: 'community', label: t.vocabulary.tabs.community },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => switchTab(t.id)}
              className={`px-3.5 py-2.5 text-sm font-medium border-b-2 transition-ui whitespace-nowrap ${
                tab === t.id
                  ? 'border-primary text-primary'
                  : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 pb-2">
          <Button size="sm" variant="secondary" onClick={() => setImportExportOpen(true)}>
            <Download className="w-3.5 h-3.5" />
            {t.vocabulary.importExport}
          </Button>
          <Button size="sm" variant="primary" onClick={() => openQuickAdd()}>
            <Plus className="w-3.5 h-3.5" />
            {t.common.addWord}
          </Button>
        </div>
      </div>

      {tab === 'collections' ? (
        <CollectionsTab
          onSelectCollection={(setId) => {
            setCollectionFilter(setId);
            setPage(1);
            switchTab('mine');
          }}
        />
      ) : null}

      {tab === 'community' ? (
        <CommunityTab onImported={() => switchTab('mine')} />
      ) : null}

      {tab === 'mine' ? (
        <div className="space-y-4">
          {/* Compact KPI bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <span>{t.vocabulary.kpiTotal}: <strong className="text-text-primary font-mono">{counts.total}</strong></span>
              <span>{t.common.status.new}: <strong className="text-text-primary font-mono">{counts.newCount}</strong></span>
              <span>{t.common.status.learning}: <strong className="text-primary font-mono">{counts.learning}</strong></span>
              <span>{t.common.status.known}: <strong className="text-success font-mono">{counts.known}</strong></span>
              <span>{t.vocabulary.kpiDue}: <strong className="text-warning font-mono">{counts.due}</strong></span>
            </div>
            {activeFilterLabel ? (
              <button
                type="button"
                onClick={() => {
                  setCollectionFilter('all');
                  setPage(1);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary-soft text-primary text-xs font-medium hover:opacity-85 transition-ui"
              >
                <span>
                  {t.vocabulary.activeFilterPrefix}: {activeFilterLabel}
                </span>
                <span aria-hidden="true">×</span>
              </button>
            ) : null}
          </div>

          {/* Search & Filters (collapsible on mobile so word list stays above the fold) */}
          <div className="space-y-2.5">
            <div className="flex sm:grid sm:grid-cols-12 gap-2">
              <div className="flex-1 sm:col-span-4 relative">
                <Search className="w-4 h-4 text-text-secondary absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t.vocabulary.searchPlaceholder}
                  className="pl-9 h-10 sm:h-9"
                />
              </div>
              <Button
                variant={mobileFiltersOpen ? 'primary' : 'outline'}
                className="sm:hidden h-10 px-3 shrink-0"
                onClick={() => setMobileFiltersOpen((v) => !v)}
                aria-expanded={mobileFiltersOpen}
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>{t.common.filter}</span>
                {[statusFilter !== 'all', posFilter !== 'all', collectionFilter !== 'all', sortBy !== 'newest'].filter(Boolean).length > 0 ? (
                  <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-surface text-text-primary text-[10px] font-bold">
                    {[statusFilter !== 'all', posFilter !== 'all', collectionFilter !== 'all', sortBy !== 'newest'].filter(Boolean).length}
                  </span>
                ) : null}
              </Button>
              <div className="hidden sm:contents">
                <Select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  className="sm:col-span-2"
                  aria-label="Lọc theo trạng thái"
                >
                    <option value="all">{t.vocabulary.allStatuses}</option>
                    <option value="new">{t.common.status.new}</option>
                    <option value="learning">{t.common.status.learning}</option>
                    <option value="known">{t.common.status.known}</option>
                </Select>
                <Select
                  value={posFilter}
                  onChange={(e) => {
                    setPosFilter(e.target.value);
                    setPage(1);
                  }}
                  className="sm:col-span-2"
                  aria-label="Lọc theo loại từ"
                >
                  <option value="all">{t.vocabulary.allPos}</option>
                  {uniquePos.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </Select>
                <Select
                  value={collectionFilter}
                  onChange={(e) => {
                    setCollectionFilter(e.target.value);
                    setPage(1);
                  }}
                  className="sm:col-span-2"
                  aria-label="Lọc theo phân loại"
                >
                  <option value="all">{t.vocabulary.allCollections}</option>
                  <optgroup label={t.vocabulary.filterGroupCefr}>
                    {CEFR_LEVELS.map((lvl) => (
                      <option key={lvl} value={`cefr:${lvl}`}>
                        {lvl} · {t.vocabulary.cefrLabels[lvl]}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label={t.vocabulary.filterGroupTopics}>
                    {TOPIC_IDS.map((topic) => (
                      <option key={topic} value={`topic:${topic}`}>
                        {t.vocabulary.topicLabels[topic]}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label={t.vocabulary.filterGroupTypes}>
                    {EXPRESSION_TYPES.map((expr) => (
                      <option key={expr} value={`expr:${expr}`}>
                        {t.vocabulary.expressionTypes[expr]}
                      </option>
                    ))}
                    <option value="type:phrases">{t.vocabulary.phrasesLabel}</option>
                  </optgroup>
                  {sets.length > 0 ? (
                    <optgroup label={t.vocabulary.filterGroupSets}>
                      {sets.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </Select>
                <Select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  className="sm:col-span-2"
                  aria-label="Sắp xếp"
                >
                  <option value="newest">{t.vocabulary.sortNewest}</option>
                  <option value="alpha">{t.vocabulary.sortAlpha}</option>
                  <option value="mastery_asc">{t.vocabulary.sortMasteryAsc}</option>
                  <option value="mastery_desc">{t.vocabulary.sortMasteryDesc}</option>
                  <option value="difficulty_desc">{t.vocabulary.sortDifficulty}</option>
                </Select>
              </div>
            </div>

            {mobileFiltersOpen ? (
              <div className="sm:hidden grid grid-cols-2 gap-2 p-3 rounded-card bg-surface border border-border animate-fade-in">
                <Select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-10"
                  aria-label="Lọc theo trạng thái"
                >
                    <option value="all">{t.vocabulary.allStatuses}</option>
                    <option value="new">{t.common.status.new}</option>
                    <option value="learning">{t.common.status.learning}</option>
                    <option value="known">{t.common.status.known}</option>
                </Select>
                <Select
                  value={posFilter}
                  onChange={(e) => {
                    setPosFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-10"
                  aria-label="Lọc theo loại từ"
                >
                  <option value="all">{t.vocabulary.allPos}</option>
                  {uniquePos.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </Select>
                <Select
                  value={collectionFilter}
                  onChange={(e) => {
                    setCollectionFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-10"
                  aria-label="Lọc theo phân loại"
                >
                  <option value="all">{t.vocabulary.allCollections}</option>
                  <optgroup label={t.vocabulary.filterGroupCefr}>
                    {CEFR_LEVELS.map((lvl) => (
                      <option key={lvl} value={`cefr:${lvl}`}>
                        {lvl} · {t.vocabulary.cefrLabels[lvl]}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label={t.vocabulary.filterGroupTopics}>
                    {TOPIC_IDS.map((topic) => (
                      <option key={topic} value={`topic:${topic}`}>
                        {t.vocabulary.topicLabels[topic]}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label={t.vocabulary.filterGroupTypes}>
                    {EXPRESSION_TYPES.map((expr) => (
                      <option key={expr} value={`expr:${expr}`}>
                        {t.vocabulary.expressionTypes[expr]}
                      </option>
                    ))}
                    <option value="type:phrases">{t.vocabulary.phrasesLabel}</option>
                  </optgroup>
                  {sets.length > 0 ? (
                    <optgroup label={t.vocabulary.filterGroupSets}>
                      {sets.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </Select>
                <Select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  className="h-10"
                  aria-label="Sắp xếp"
                >
                  <option value="newest">{t.vocabulary.sortNewest}</option>
                  <option value="alpha">{t.vocabulary.sortAlpha}</option>
                  <option value="mastery_asc">{t.vocabulary.sortMasteryAsc}</option>
                  <option value="mastery_desc">{t.vocabulary.sortMasteryDesc}</option>
                  <option value="difficulty_desc">{t.vocabulary.sortDifficulty}</option>
                </Select>
              </div>
            ) : null}
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={<BookOpen className="w-5 h-5" />}
              title={t.vocabulary.emptyTitle}
              description={t.vocabulary.emptyDesc}
              action={
                <Button variant="primary" size="sm" onClick={() => openQuickAdd(query.trim())}>
                  <Plus className="w-3.5 h-3.5" />
                  {t.vocabulary.addNew}
                </Button>
              }
            />
          ) : (
            <>
              {/* Desktop Table (PRD §9.2) */}
              <div className="hidden md:block bg-surface border border-border rounded-card overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-surface-secondary/60 border-b border-border text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                    <tr>
                      <th className="py-2.5 px-4">{t.vocabulary.cols.term}</th>
                      <th className="py-2.5 px-3">{t.vocabulary.cols.ipa}</th>
                      <th className="py-2.5 px-3">{t.vocabulary.cols.meaning}</th>
                      <th className="py-2.5 px-3">{t.vocabulary.cols.pos}</th>
                      <th className="py-2.5 px-3">{t.vocabulary.cols.status}</th>
                      <th className="py-2.5 px-3 w-32">{t.vocabulary.cols.mastery}</th>
                      <th className="py-2.5 px-4 text-right">{t.vocabulary.cols.actions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-sm">
                    {pageItems.map((item) => {
                      const p = progressMap[item.id];
                      const st = p?.status || 'new';
                      const mastery = p?.mastery ?? 0;
                      return (
                        <tr
                          key={item.id}
                          onClick={() => openWordDetail(item.id)}
                          className="cursor-pointer hover:bg-surface-secondary/50 transition-ui"
                        >
                          <td className="py-3 px-4 font-semibold text-text-primary whitespace-nowrap">
                            {item.term}
                          </td>
                          <td className="py-3 px-3 font-mono text-xs text-text-secondary whitespace-nowrap">
                            {item.ipa || '—'}
                          </td>
                          <td className="py-3 px-3 text-xs text-text-primary max-w-xs truncate">
                            {item.meanings_vi.join(', ')}
                          </td>
                          <td className="py-3 px-3 text-xs text-text-secondary whitespace-nowrap">
                            {(() => {
                              const expr =
                                item.expression_type ??
                                inferExpressionType({
                                  term: item.term,
                                  pos: item.pos,
                                  item_type: item.item_type,
                                });
                              return expr !== 'single_word'
                                ? t.vocabulary.expressionTypes[expr]
                                : item.pos || '—';
                            })()}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <Badge tone={st === 'known' ? 'success' : st === 'learning' ? 'primary' : 'neutral'}>
                              {t.common.status[st]}
                            </Badge>
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-2">
                              <ProgressBar value={mastery} tone={mastery >= 80 ? 'success' : 'primary'} height="h-1.5" />
                              <span className="text-[11px] font-mono text-text-secondary w-8 text-right">
                                {mastery}%
                              </span>
                            </div>
                          </td>
                          <td
                            className="py-2.5 px-4 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-0.5">
                              <Button
                                size="icon"
                                variant="ghost"
                                aria-label={`Nghe ${item.term}`}
                                onClick={() => AudioEngine.speak(item.term, false, settings.speechRate)}
                              >
                                <Volume2 className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                aria-label={`Sửa ${item.term}`}
                                onClick={() => openWordDetail(item.id)}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                aria-label={`Xóa ${item.term}`}
                                onClick={() => setDeletingId(item.id)}
                              >
                                <Trash2 className="w-3.5 h-3.5 text-text-secondary hover:text-danger" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile card/list view */}
              <div className="md:hidden space-y-2">
                {pageItems.map((item) => {
                  const p = progressMap[item.id];
                  const st = p?.status || 'new';
                  return (
                    <div
                      key={item.id}
                      onClick={() => openWordDetail(item.id)}
                      className="bg-surface border border-border rounded-card p-3.5 flex items-start justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm text-text-primary">{item.term}</span>
                          {item.ipa ? (
                            <span className="text-xs font-mono text-text-secondary">{item.ipa}</span>
                          ) : null}
                        </div>
                        <p className="text-xs text-text-secondary truncate">
                          {item.meanings_vi.join(', ')}
                        </p>
                        <div className="flex items-center gap-2 pt-1">
                          <Badge tone={st === 'known' ? 'success' : st === 'learning' ? 'primary' : 'neutral'}>
                            {st}
                          </Badge>
                          <span className="text-[11px] font-mono text-text-secondary">
                            Mastery {p?.mastery ?? 0}%
                          </span>
                        </div>
                      </div>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Phát âm"
                        onClick={(e) => {
                          e.stopPropagation();
                          AudioEngine.speak(item.term, false, settings.speechRate);
                        }}
                      >
                        <Volume2 className="w-4 h-4 text-primary" />
                      </Button>
                    </div>
                  );
                })}
              </div>

              {/* Pagination */}
              {totalPages > 1 ? (
                <div className="flex items-center justify-between pt-1 text-xs text-text-secondary">
                  <span>
                    Hiển thị {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} / {filtered.length} từ
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </Button>
                    <span className="font-mono px-2">
                      {safePage} / {totalPages}
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      <ImportExportModal open={importExportOpen} onOpenChange={setImportExportOpen} />

      <ConfirmDialog
        open={Boolean(deletingId)}
        onOpenChange={(v) => {
          if (!v) setDeletingId(null);
        }}
        title={t.vocabulary.deleteTitle}
        description={t.vocabulary.deleteDesc}
        confirmLabel={t.common.delete}
        destructive
        onConfirm={async () => {
          if (!deletingId) return;
          await deleteItem(deletingId);
          setDeletingId(null);
          pushToast('Đã xóa từ vựng.', 'info');
        }}
      />
    </PageContainer>
  );
}
