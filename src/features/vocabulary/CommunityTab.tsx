import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Globe,
  RefreshCw,
  Eye,
  Download,
  Share2,
  Search,
  Trash2,
  FolderOpen,
  ChevronDown,
  Check,
  Layers,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select, Textarea } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Dialog';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/States';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { useAppStore } from '@/stores/app.store';
import { useUIStore } from '@/stores/ui.store';
import { getSupabaseClient } from '@/infrastructure/database/remote/supabase';
import { RemoteVocabularyRepository } from '@/infrastructure/database/remote/repositories';
import type { CommunityPack, CommunityPackItemSnapshot } from '@/core/domain/collection';
import { createManualVocabularyItem } from '@/core/services/VocabularyService';
import {
  buildExistingTermIndex,
  countOwnedSnapshots,
  filterNewSnapshots,
  getPackItemCount,
  groupCommunityPacks,
  type CommunitySeries,
} from '@/core/services/CommunityGrouping';
import { getErrorMessage } from '@/core/utils/errors';
import { normalizeAnswer, normalizeVietnamese } from '@/core/utils/normalize';
import { useI18n } from '@/core/i18n/useI18n';

const fill = (tpl: string, vars: Record<string, string | number>) =>
  tpl.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));

function buildWordFromSnapshot(snap: CommunityPackItemSnapshot, sourceTitle: string) {
  return createManualVocabularyItem({
    term: snap.term,
    meaningsVi: snap.meanings_vi,
    pos: snap.pos,
    expressionType: snap.expression_type,
    ipa: snap.ipa,
    definitionEn: snap.definition_en,
    senseLabel: snap.sense_label || undefined,
    usageNote: snap.usage_note || undefined,
    acceptedAnswers: snap.accepted_answers,
    collocations: snap.collocations,
    synonyms: snap.synonyms,
    antonyms: snap.antonyms,
    examples: snap.examples,
    tags: snap.tags,
    difficulty: snap.difficulty,
    sourceTitle,
    sourceType: 'community',
    aiGenerated: false,
    aiMeta: { generated_by: 'community', review_status: 'unreviewed' },
  });
}

function SnapshotWordRow({ item }: { item: CommunityPackItemSnapshot }) {
  return (
    <div className="px-3.5 py-2.5 flex items-start justify-between gap-2 text-xs">
      <div className="min-w-0">
        <div className="font-semibold text-sm text-text-primary break-words">
          {item.term}{' '}
          {item.ipa ? (
            <span className="font-mono text-xs font-normal text-text-secondary">{item.ipa}</span>
          ) : null}
        </div>
        <div className="text-text-secondary mt-0.5">{item.meanings_vi.join(', ')}</div>
        {item.usage_note ? (
          <div className="text-[11px] text-primary/90 mt-1">{item.usage_note}</div>
        ) : null}
      </div>
      <Badge tone="neutral" className="shrink-0">
        {item.pos || item.item_type}
      </Badge>
    </div>
  );
}

export function CommunityTab({ onImported }: { onImported: () => void }) {
  const user = useAppStore((s) => s.user);
  const items = useAppStore((s) => s.items);
  const getUsername = useAppStore((s) => s.getUsername);
  const saveBatchItems = useAppStore((s) => s.saveBatchItems);
  const pushToast = useUIStore((s) => s.pushToast);
  const { lang, t } = useI18n();

  const [search, setSearch] = useState('');
  const [previewPackId, setPreviewPackId] = useState<string | null>(null);
  const [activeSeriesId, setActiveSeriesId] = useState<string | null>(null);
  const [seriesSearch, setSeriesSearch] = useState('');
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set());
  const [importingKey, setImportingKey] = useState<string | null>(null);

  const [loadedItemsByPack, setLoadedItemsByPack] = useState<
    Record<string, CommunityPackItemSnapshot[]>
  >({});
  const [loadingPackIds, setLoadingPackIds] = useState<Set<string>>(new Set());
  const loadedRef = useRef<Record<string, CommunityPackItemSnapshot[]>>({});
  const inFlightRef = useRef<Map<string, Promise<void>>>(new Map());

  const [publishOpen, setPublishOpen] = useState(false);
  const [pubTitle, setPubTitle] = useState('');
  const [pubDesc, setPubDesc] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [publishing, setPublishing] = useState(false);
  const [targetPackId, setTargetPackId] = useState<string>('__new__');
  const [absorbOthers, setAbsorbOthers] = useState(false);
  const [deletingPack, setDeletingPack] = useState<CommunityPack | null>(null);

  // Fast single-query catalog fetch (metadata + item counts only — no 2MB upfront payload)
  const query = useQuery({
    queryKey: ['community_packs_summaries'],
    queryFn: async () => {
      const client = getSupabaseClient();
      if (!client) throw new Error('Supabase chưa được cấu hình.');
      const repo = new RemoteVocabularyRepository(client);
      return repo.fetchCommunityPackSummaries();
    },
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const hydratedPacks = useMemo(() => {
    const raw = query.data || [];
    return raw.map((p) => {
      const cached = loadedItemsByPack[p.id];
      if (cached) {
        return { ...p, items: cached, item_count: cached.length, items_loaded: true };
      }
      return p;
    });
  }, [query.data, loadedItemsByPack]);

  const packById = useMemo(() => {
    const m = new Map<string, CommunityPack>();
    for (const p of hydratedPacks) m.set(p.id, p);
    return m;
  }, [hydratedPacks]);

  const ensurePacksLoaded = useCallback(
    async (packIds: string[]): Promise<Record<string, CommunityPackItemSnapshot[]>> => {
      const unique = Array.from(new Set(packIds.filter(Boolean)));
      const missing: string[] = [];
      const waiting: Promise<void>[] = [];

      for (const id of unique) {
        if (loadedRef.current[id]) continue;
        const p = packById.get(id);
        if (p && p.items_loaded !== false) {
          loadedRef.current[id] = p.items;
          continue;
        }
        const pending = inFlightRef.current.get(id);
        if (pending) {
          waiting.push(pending);
        } else {
          missing.push(id);
        }
      }

      if (missing.length > 0) {
        const client = getSupabaseClient();
        if (!client) throw new Error('Supabase chưa được cấu hình.');
        const repo = new RemoteVocabularyRepository(client);

        setLoadingPackIds((prev) => {
          const next = new Set(prev);
          for (const id of missing) next.add(id);
          return next;
        });

        const req = repo
          .fetchCommunityPacksItems(missing)
          .then((fetched) => {
            const patch: Record<string, CommunityPackItemSnapshot[]> = {};
            for (const [id, list] of fetched.entries()) {
              loadedRef.current[id] = list;
              patch[id] = list;
            }
            setLoadedItemsByPack((prev) => ({ ...prev, ...patch }));
          })
          .finally(() => {
            for (const id of missing) inFlightRef.current.delete(id);
            setLoadingPackIds((prev) => {
              const next = new Set(prev);
              for (const id of missing) next.delete(id);
              return next;
            });
          });

        for (const id of missing) inFlightRef.current.set(id, req);
        waiting.push(req);
      }

      if (waiting.length > 0) {
        await Promise.all(waiting);
      }

      const out: Record<string, CommunityPackItemSnapshot[]> = {};
      for (const id of unique) {
        out[id] = loadedRef.current[id] || packById.get(id)?.items || [];
      }
      return out;
    },
    [packById]
  );

  const existingIndex = useMemo(() => buildExistingTermIndex(items), [items]);

  const catalog = useMemo(
    () => groupCommunityPacks(hydratedPacks, lang),
    [hydratedPacks, lang]
  );

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qVi = normalizeVietnamese(search);
    if (!q) return catalog;
    return catalog.filter((entry) => {
      const matchesText = (text: string) =>
        text.toLowerCase().includes(q) || (qVi.length > 0 && normalizeVietnamese(text).includes(qVi));

      if (entry.kind === 'series') {
        return (
          matchesText(entry.title) ||
          matchesText(entry.description) ||
          matchesText(entry.author_label) ||
          entry.sections.some((sec) => matchesText(sec.title) || matchesText(sec.description))
        );
      }
      return (
        matchesText(entry.pack.title) ||
        matchesText(entry.pack.description) ||
        matchesText(entry.pack.author_label)
      );
    });
  }, [catalog, search]);

  const activeSeries: CommunitySeries | null = useMemo(() => {
    if (!activeSeriesId) return null;
    const found = catalog.find((e) => e.kind === 'series' && e.id === activeSeriesId);
    return found && found.kind === 'series' ? found : null;
  }, [catalog, activeSeriesId]);

  const previewPack: CommunityPack | null = useMemo(
    () => (previewPackId ? packById.get(previewPackId) || null : null),
    [previewPackId, packById]
  );

  // When searching words inside an open series modal, lazily load that series in 1 request (debounced)
  useEffect(() => {
    if (!activeSeries || activeSeries.allLoaded) return;
    if (seriesSearch.trim().length < 2) return;
    const timer = setTimeout(() => {
      void ensurePacksLoaded(activeSeries.sections.map((s) => s.id)).catch(() => {
        // ignore transient errors during search preload
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [activeSeries, seriesSearch, ensurePacksLoaded]);

  const activeSeriesStats = useMemo(() => {
    if (!activeSeries) return null;
    if (!activeSeries.allLoaded) {
      return { owned: 0, fresh: activeSeries.totalCount, total: activeSeries.totalCount, known: false };
    }
    const counts = countOwnedSnapshots(activeSeries.allItems, existingIndex);
    return { ...counts, known: true };
  }, [activeSeries, existingIndex]);

  const visibleSeriesSections = useMemo(() => {
    if (!activeSeries) return [];
    const q = seriesSearch.trim().toLowerCase();
    const qVi = normalizeVietnamese(seriesSearch);

    return activeSeries.sections
      .map((section, idx) => {
        const isLoaded = section.items_loaded !== false;
        const total = getPackItemCount(section);
        const stats = isLoaded
          ? { ...countOwnedSnapshots(section.items, existingIndex), known: true }
          : { owned: 0, fresh: total, total, known: false };

        if (!q) {
          return {
            section,
            indexLabel: String(idx + 1).padStart(2, '0'),
            stats,
            isLoaded,
            displayItems: section.items,
            matchedWordCount: 0,
            hasQuery: false,
          };
        }

        const titleMatch =
          section.title.toLowerCase().includes(q) ||
          section.description.toLowerCase().includes(q) ||
          (qVi.length > 0 &&
            (normalizeVietnamese(section.title).includes(qVi) ||
              normalizeVietnamese(section.description).includes(qVi)));

        const wordMatches = isLoaded
          ? section.items.filter((it) => {
              if (it.term.toLowerCase().includes(q)) return true;
              if (it.pos.toLowerCase().includes(q)) return true;
              return it.meanings_vi.some(
                (m) =>
                  m.toLowerCase().includes(q) ||
                  (qVi.length > 0 && normalizeVietnamese(m).includes(qVi))
              );
            })
          : [];

        if (!titleMatch && wordMatches.length === 0) return null;
        return {
          section,
          indexLabel: String(idx + 1).padStart(2, '0'),
          stats,
          isLoaded,
          displayItems: wordMatches.length > 0 ? wordMatches : section.items,
          matchedWordCount: wordMatches.length,
          hasQuery: true,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [activeSeries, seriesSearch, existingIndex]);

  // Personal packs owned by the signed-in user (exclude curated LexiFlow library packs from auto-merge!)
  const myPacks = useMemo(
    () =>
      hydratedPacks
        .filter((p) => user && p.owner_id === user.id && p.author_label !== 'LexiFlow')
        .sort((a, b) => getPackItemCount(b) - getPackItemCount(a)),
    [hydratedPacks, user]
  );
  const otherMyPacks = myPacks.filter((p) => p.id !== targetPackId);

  const mergePreview = useMemo(() => {
    if (targetPackId === '__new__') return null;
    const target = myPacks.find((p) => p.id === targetPackId);
    if (!target || target.items_loaded === false) return null;
    const sources = absorbOthers ? [target, ...otherMyPacks] : [target];
    if (sources.some((p) => p.items_loaded === false)) return null;
    const keys = new Set<string>();
    for (const p of sources) for (const it of p.items) keys.add(normalizeAnswer(it.term));
    let added = 0;
    let updated = 0;
    const seen = new Set<string>();
    for (const it of items) {
      if (!selectedIds.has(it.id)) continue;
      const k = normalizeAnswer(it.term);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      if (keys.has(k)) updated += 1;
      else added += 1;
    }
    return { added, updated, total: keys.size + added };
  }, [targetPackId, myPacks, otherMyPacks, absorbOthers, items, selectedIds]);

  const importPackIds = async (params: {
    key: string;
    title: string;
    packIds: string[];
    closeAfter?: boolean;
  }) => {
    if (importingKey) return;
    setImportingKey(params.key);
    try {
      const loadedMap = await ensurePacksLoaded(params.packIds);
      const combined: CommunityPackItemSnapshot[] = [];
      for (const id of params.packIds) {
        combined.push(...(loadedMap[id] || []));
      }
      const { fresh, skipped } = filterNewSnapshots(combined, existingIndex);
      if (fresh.length === 0) {
        pushToast(t.vocabulary.importAllOwnedToast, 'info');
        return;
      }
      const created = fresh.map((snap) => buildWordFromSnapshot(snap, params.title));
      await saveBatchItems(created, null, params.title);
      pushToast(
        fill(t.vocabulary.importResultToast, { added: created.length, skipped }),
        'success'
      );
      if (params.closeAfter) {
        setPreviewPackId(null);
        setActiveSeriesId(null);
        onImported();
      }
    } catch (err) {
      pushToast(getErrorMessage(err, t.common.errorTitle), 'error');
    } finally {
      setImportingKey(null);
    }
  };

  const openSeries = (series: CommunitySeries) => {
    setActiveSeriesId(series.id);
    setSeriesSearch('');
    setExpandedSections(new Set());
  };

  const openPreviewPack = (pack: CommunityPack) => {
    setPreviewPackId(pack.id);
    void ensurePacksLoaded([pack.id]).catch((err) => {
      pushToast(getErrorMessage(err, t.common.errorTitle), 'error');
    });
  };

  const toggleSection = (sectionId: string) => {
    const willExpand = !expandedSections.has(sectionId);
    setExpandedSections((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      return next;
    });
    if (willExpand) {
      void ensurePacksLoaded([sectionId]).catch((err) => {
        pushToast(getErrorMessage(err, t.common.errorTitle), 'error');
      });
    }
  };

  const handleRefresh = () => {
    loadedRef.current = {};
    setLoadedItemsByPack({});
    void query.refetch();
  };

  const openPublish = () => {
    if (!user) {
      pushToast('Vui lòng đăng nhập trong Settings để chia sẻ lên Community.', 'warning');
      return;
    }
    setPubTitle(`Bộ từ của @${getUsername()}`);
    setPubDesc('');
    setSelectedIds(new Set(items.map((i) => i.id)));
    const primary = myPacks[0];
    if (primary) {
      setTargetPackId(primary.id);
      setPubTitle(primary.title);
      setPubDesc(primary.description);
      setAbsorbOthers(myPacks.length > 1);
      void ensurePacksLoaded(myPacks.map((p) => p.id)).catch(() => {
        // merge preview is optional; merge RPC still runs server-side
      });
    } else {
      setTargetPackId('__new__');
      setAbsorbOthers(false);
    }
    setPublishOpen(true);
  };

  const changeTarget = (id: string) => {
    setTargetPackId(id);
    const pack = myPacks.find((p) => p.id === id);
    if (pack) {
      setPubTitle(pack.title);
      setPubDesc(pack.description);
    } else {
      setPubTitle(`Bộ từ của @${getUsername()}`);
      setPubDesc('');
      setAbsorbOthers(false);
    }
  };

  const handlePublish = async () => {
    const client = getSupabaseClient();
    if (!client || !user) return;
    if (!pubTitle.trim() || selectedIds.size === 0) {
      pushToast('Nhập tên bộ từ và chọn ít nhất 1 từ.', 'warning');
      return;
    }
    setPublishing(true);
    try {
      const repo = new RemoteVocabularyRepository(client);
      const schemaMode = await repo.detectSchemaMode();
      if (schemaMode === 'missing') {
        throw new Error('Chưa tạo bảng dữ liệu trên Supabase.');
      }
      const chosen = items.filter((i) => selectedIds.has(i.id));
      if (targetPackId !== '__new__' && schemaMode === 'v2') {
        const res = await repo.mergeIntoCommunityPack({
          packId: targetPackId,
          userId: user.id,
          title: pubTitle.trim(),
          description: pubDesc.trim(),
          items: chosen,
          absorbPackIds: absorbOthers ? otherMyPacks.map((p) => p.id) : [],
        });
        pushToast(
          fill(t.vocabulary.shareUpdatedToast, {
            title: pubTitle.trim(),
            added: res.added,
            updated: res.updated,
            total: res.total,
          }),
          'success'
        );
        setPublishOpen(false);
        handleRefresh();
        return;
      }
      await repo.publishCommunityPack({
        userId: user.id,
        authorLabel: getUsername() || 'member',
        title: pubTitle.trim(),
        description: pubDesc.trim(),
        items: chosen,
        schemaMode,
      });
      pushToast(`Đã xuất bản snapshot "${pubTitle.trim()}" (${chosen.length} từ).`, 'success');
      setPublishOpen(false);
      handleRefresh();
    } catch (err) {
      pushToast(getErrorMessage(err, 'Không thể chia sẻ bộ từ.'), 'error');
    } finally {
      setPublishing(false);
    }
  };

  const handleDeletePack = async () => {
    const client = getSupabaseClient();
    if (!client || !user || !deletingPack) return;
    try {
      const repo = new RemoteVocabularyRepository(client);
      const schemaMode = await repo.detectSchemaMode();
      await repo.deleteCommunityPack({
        packId: deletingPack.id,
        userId: user.id,
        schemaMode,
      });
      if (previewPackId === deletingPack.id) {
        setPreviewPackId(null);
      }
      setDeletingPack(null);
      pushToast(t.vocabulary.unshareDoneToast, 'success');
      handleRefresh();
    } catch (err) {
      pushToast(getErrorMessage(err, t.common.errorTitle), 'error');
    }
  };

  const activeSeriesLoading = Boolean(
    activeSeries && activeSeries.sections.some((s) => loadingPackIds.has(s.id))
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-4 h-4 text-text-secondary absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.vocabulary.communitySearch}
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={handleRefresh}>
            <RefreshCw className={`w-3.5 h-3.5 ${query.isFetching ? 'animate-spin' : ''}`} />
            {t.common.refresh}
          </Button>
          <Button size="sm" variant="primary" onClick={openPublish}>
            <Share2 className="w-3.5 h-3.5" />
            {t.vocabulary.shareSet}
          </Button>
        </div>
      </div>

      {query.isLoading ? (
        <LoadingState label={t.vocabulary.communityLoading} />
      ) : query.isError ? (
        <ErrorState
          title={t.vocabulary.communityErrorTitle}
          message={getErrorMessage(query.error)}
          onRetry={handleRefresh}
        />
      ) : filteredCatalog.length === 0 ? (
        <EmptyState
          icon={<Globe className="w-5 h-5" />}
          title={t.vocabulary.communityEmptyTitle}
          description={t.vocabulary.communityEmptyDesc}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredCatalog.map((entry) => {
            if (entry.kind === 'series') {
              const stats = entry.allLoaded
                ? countOwnedSnapshots(entry.allItems, existingIndex)
                : null;
              const allOwned = Boolean(stats && stats.total > 0 && stats.fresh === 0);
              const isImporting = importingKey === entry.id;

              return (
                <div
                  key={entry.id}
                  className="bg-surface border border-border rounded-card p-5 flex flex-col justify-between gap-4 hover:border-primary/40 transition-ui"
                >
                  <button
                    type="button"
                    onClick={() => openSeries(entry)}
                    className="text-left space-y-2.5 flex-1 cursor-pointer focus:outline-none"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <span className="mt-0.5 p-1.5 rounded-[8px] bg-primary-soft text-primary shrink-0">
                          <Layers className="w-4 h-4" />
                        </span>
                        <h3 className="text-sm font-semibold leading-snug text-text-primary">
                          {entry.title}
                        </h3>
                      </div>
                      <Badge tone="primary" className="shrink-0">
                        {entry.totalCount} {t.common.words}
                      </Badge>
                    </div>
                    {entry.description ? (
                      <p className="text-xs text-text-secondary line-clamp-2 leading-relaxed">
                        {entry.description}
                      </p>
                    ) : null}
                    <div className="flex items-center flex-wrap gap-1.5 text-[11px] text-text-secondary">
                      <span>{entry.source}</span>
                      <span aria-hidden="true">·</span>
                      <Badge tone="neutral">
                        {fill(t.vocabulary.seriesBadge, { n: entry.sections.length })}
                      </Badge>
                      {allOwned ? (
                        <Badge tone="success">
                          <Check className="w-3 h-3" />
                          {t.vocabulary.importedAllBadge}
                        </Badge>
                      ) : stats && stats.owned > 0 ? (
                        <Badge tone="success">
                          {fill(t.vocabulary.ownedCountBadge, {
                            owned: stats.owned,
                            total: stats.total,
                          })}
                        </Badge>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {entry.sections.slice(0, 3).map((sec) => (
                        <span
                          key={sec.id}
                          className="px-2 py-0.5 rounded bg-surface-secondary text-[11px] text-text-secondary max-w-full truncate"
                        >
                          {sec.title}
                        </span>
                      ))}
                      {entry.sections.length > 3 ? (
                        <span className="px-1.5 py-0.5 text-[11px] text-text-secondary">
                          +{entry.sections.length - 3}
                        </span>
                      ) : null}
                    </div>
                  </button>
                  <div className="flex gap-2 pt-3 border-t border-border">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="flex-1"
                      onClick={() => openSeries(entry)}
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      {t.vocabulary.viewSections}
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      className="flex-1"
                      disabled={allOwned || Boolean(importingKey)}
                      onClick={() =>
                        void importPackIds({
                          key: entry.id,
                          title: entry.title,
                          packIds: entry.sections.map((s) => s.id),
                          closeAfter: true,
                        })
                      }
                    >
                      {isImporting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : allOwned ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      {isImporting
                        ? t.vocabulary.importingProgress
                        : allOwned
                          ? t.vocabulary.importedAllBadge
                          : t.vocabulary.importAll}
                    </Button>
                  </div>
                </div>
              );
            }

            const pack = entry.pack;
            const totalCount = getPackItemCount(pack);
            const stats =
              pack.items_loaded !== false
                ? countOwnedSnapshots(pack.items, existingIndex)
                : null;
            const allOwned = Boolean(stats && stats.total > 0 && stats.fresh === 0);
            const isImporting = importingKey === pack.id;
            const isOwnedByUser =
              Boolean(user) && pack.owner_id === user?.id && pack.author_label !== 'LexiFlow';

            return (
              <div
                key={pack.id}
                className="bg-surface border border-border rounded-card p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold">{pack.title}</h3>
                    <div className="flex items-center gap-1 shrink-0">
                      {isOwnedByUser ? (
                        <Badge tone="success">{t.vocabulary.ownPackBadge}</Badge>
                      ) : null}
                      <Badge tone="primary">
                        {totalCount} {t.common.words}
                      </Badge>
                    </div>
                  </div>
                  {pack.description ? (
                    <p className="text-xs text-text-secondary line-clamp-2">{pack.description}</p>
                  ) : null}
                  <div className="flex items-center flex-wrap gap-1.5 text-[11px] text-text-secondary">
                    <span>{pack.source}</span>
                    {allOwned ? (
                      <Badge tone="success">
                        <Check className="w-3 h-3" />
                        {t.vocabulary.importedAllBadge}
                      </Badge>
                    ) : stats && stats.owned > 0 ? (
                      <Badge tone="success">
                        {fill(t.vocabulary.ownedCountBadge, {
                          owned: stats.owned,
                          total: stats.total,
                        })}
                      </Badge>
                    ) : null}
                  </div>
                  {pack.items.length > 0 ? (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {pack.items.slice(0, 4).map((it, i) => (
                        <span key={i} className="px-2 py-0.5 rounded bg-surface-secondary text-[11px]">
                          {it.term}
                        </span>
                      ))}
                      {pack.items.length > 4 ? (
                        <span className="text-[11px] text-text-secondary">
                          +{pack.items.length - 4}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <div className="flex gap-2 pt-3 border-t border-border">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="flex-1"
                    onClick={() => openPreviewPack(pack)}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {t.common.preview}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    className="flex-1"
                    disabled={allOwned || Boolean(importingKey)}
                    onClick={() =>
                      void importPackIds({
                        key: pack.id,
                        title: pack.title,
                        packIds: [pack.id],
                        closeAfter: true,
                      })
                    }
                  >
                    {isImporting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : allOwned ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    {isImporting
                      ? t.vocabulary.importingProgress
                      : allOwned
                        ? t.vocabulary.importedAllBadge
                        : t.vocabulary.importCopy}
                  </Button>
                  {isOwnedByUser ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t.vocabulary.unshareBtn}
                      title={t.vocabulary.unshareBtn}
                      onClick={() => setDeletingPack(pack)}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-text-secondary hover:text-danger" />
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Consolidated series explorer modal */}
      <Modal
        open={Boolean(activeSeries)}
        onOpenChange={(v) => {
          if (!v) setActiveSeriesId(null);
        }}
        title={activeSeries?.title || ''}
        description={
          activeSeries && activeSeriesStats
            ? `${fill(t.vocabulary.seriesBadge, { n: activeSeries.sections.length })} · ${activeSeriesStats.total} ${t.common.words} · ${activeSeries.source}`
            : ''
        }
        maxWidth="max-w-3xl"
      >
        {activeSeries && activeSeriesStats ? (
          <div className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                {activeSeriesLoading && seriesSearch.trim().length >= 2 ? (
                  <Loader2 className="w-4 h-4 text-primary animate-spin absolute left-3 top-1/2 -translate-y-1/2" />
                ) : (
                  <Search className="w-4 h-4 text-text-secondary absolute left-3 top-1/2 -translate-y-1/2" />
                )}
                <Input
                  value={seriesSearch}
                  onChange={(e) => setSeriesSearch(e.target.value)}
                  placeholder={t.vocabulary.searchInSeries}
                  className="pl-9"
                />
              </div>
              <Button
                size="sm"
                variant="primary"
                disabled={
                  (activeSeriesStats.known && activeSeriesStats.fresh === 0) ||
                  Boolean(importingKey)
                }
                onClick={() =>
                  void importPackIds({
                    key: activeSeries.id,
                    title: activeSeries.title,
                    packIds: activeSeries.sections.map((s) => s.id),
                    closeAfter: true,
                  })
                }
              >
                {importingKey === activeSeries.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : activeSeriesStats.known && activeSeriesStats.fresh === 0 ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                {importingKey === activeSeries.id
                  ? t.vocabulary.importingProgress
                  : activeSeriesStats.known && activeSeriesStats.fresh === 0
                    ? t.vocabulary.importedAllBadge
                    : activeSeriesStats.known
                      ? fill(t.vocabulary.importAllCount, { n: activeSeriesStats.fresh })
                      : `${t.vocabulary.importAll} (${activeSeriesStats.total})`}
              </Button>
            </div>

            {visibleSeriesSections.length === 0 ? (
              <div className="py-10 text-center text-sm text-text-secondary border border-dashed border-border rounded-[12px]">
                {activeSeriesLoading ? t.common.loading : t.vocabulary.noMatchingSections}
              </div>
            ) : (
              <div className="border border-border rounded-[12px] divide-y divide-border overflow-hidden">
                {visibleSeriesSections.map(
                  ({
                    section,
                    indexLabel,
                    stats,
                    isLoaded,
                    displayItems,
                    matchedWordCount,
                    hasQuery,
                  }) => {
                    const autoExpand =
                      hasQuery && matchedWordCount > 0 && visibleSeriesSections.length <= 3;
                    const isExpanded = expandedSections.has(section.id) || autoExpand;
                    const sectionAllOwned = stats.known && stats.total > 0 && stats.fresh === 0;
                    const isSectionImporting = importingKey === section.id;
                    const isSectionLoading = loadingPackIds.has(section.id);

                    return (
                      <div key={section.id} className="bg-surface">
                        <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-3.5 py-3 hover:bg-surface-secondary/45 transition-ui">
                          <button
                            type="button"
                            onClick={() => toggleSection(section.id)}
                            className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer focus:outline-none"
                            aria-expanded={isExpanded}
                          >
                            <span className="w-7 h-7 rounded-[8px] bg-surface-secondary text-text-secondary text-[11px] font-mono font-semibold flex items-center justify-center shrink-0">
                              {indexLabel}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-medium text-text-primary leading-snug">
                                {section.title}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-text-secondary">
                                <span>
                                  {stats.total} {t.common.words}
                                </span>
                                {sectionAllOwned ? (
                                  <Badge tone="success" className="py-0 px-1.5 text-[10px]">
                                    <Check className="w-2.5 h-2.5" />
                                    {t.vocabulary.importedAllBadge}
                                  </Badge>
                                ) : stats.known && stats.owned > 0 ? (
                                  <span className="text-success font-medium">
                                    ·{' '}
                                    {fill(t.vocabulary.ownedCountBadge, {
                                      owned: stats.owned,
                                      total: stats.total,
                                    })}
                                  </span>
                                ) : null}
                                {hasQuery && matchedWordCount > 0 ? (
                                  <Badge tone="primary" className="py-0 px-1.5 text-[10px]">
                                    {fill(t.vocabulary.matchedWordsBadge, { n: matchedWordCount })}
                                  </Badge>
                                ) : null}
                              </div>
                            </div>
                          </button>
                          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                            <Button
                              size="sm"
                              variant={sectionAllOwned ? 'ghost' : 'secondary'}
                              disabled={sectionAllOwned || Boolean(importingKey)}
                              onClick={(e) => {
                                e.stopPropagation();
                                void importPackIds({
                                  key: section.id,
                                  title: section.title,
                                  packIds: [section.id],
                                  closeAfter: false,
                                });
                              }}
                            >
                              {isSectionImporting ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : sectionAllOwned ? (
                                <Check className="w-3.5 h-3.5 text-success" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                              {isSectionImporting
                                ? t.vocabulary.importingProgress
                                : sectionAllOwned
                                  ? t.vocabulary.importedAllBadge
                                  : t.vocabulary.importSection}
                            </Button>
                            <button
                              type="button"
                              onClick={() => toggleSection(section.id)}
                              aria-label={section.title}
                              className="p-1.5 rounded-[8px] text-text-secondary hover:text-text-primary hover:bg-surface-secondary transition-ui"
                            >
                              <ChevronDown
                                className={`w-4 h-4 transition-transform duration-150 ${
                                  isExpanded ? 'rotate-180' : ''
                                }`}
                              />
                            </button>
                          </div>
                        </div>

                        {isExpanded ? (
                          <div className="border-t border-border bg-surface-secondary/30 max-h-[40vh] overflow-y-auto divide-y divide-border/80 animate-fade-in">
                            {!isLoaded || isSectionLoading ? (
                              <div className="py-6 flex items-center justify-center gap-2 text-xs text-text-secondary">
                                <Loader2 className="w-4 h-4 animate-spin text-primary" />
                                <span>{t.common.loading}</span>
                              </div>
                            ) : (
                              displayItems.map((it, i) => (
                                <SnapshotWordRow key={`${section.id}-${it.term}-${i}`} item={it} />
                              ))
                            )}
                          </div>
                        ) : null}
                      </div>
                    );
                  }
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-xs text-text-secondary">
                {activeSeriesStats.known
                  ? activeSeriesStats.fresh > 0
                    ? fill(t.vocabulary.remainingNewWords, { n: activeSeriesStats.fresh })
                    : t.vocabulary.allWordsOwned
                  : `${fill(t.vocabulary.seriesBadge, { n: activeSeries.sections.length })} · ${activeSeriesStats.total} ${t.common.words}`}
              </span>
              <div className="flex items-center gap-2 ml-auto">
                <Button variant="secondary" onClick={() => setActiveSeriesId(null)}>
                  {t.common.close}
                </Button>
                <Button
                  variant="primary"
                  disabled={
                    (activeSeriesStats.known && activeSeriesStats.fresh === 0) ||
                    Boolean(importingKey)
                  }
                  onClick={() =>
                    void importPackIds({
                      key: activeSeries.id,
                      title: activeSeries.title,
                      packIds: activeSeries.sections.map((s) => s.id),
                      closeAfter: true,
                    })
                  }
                >
                  {importingKey === activeSeries.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : activeSeriesStats.known && activeSeriesStats.fresh === 0 ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  {importingKey === activeSeries.id
                    ? t.vocabulary.importingProgress
                    : activeSeriesStats.known && activeSeriesStats.fresh === 0
                      ? t.vocabulary.importedAllBadge
                      : t.vocabulary.importAll}
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Preview standalone pack modal */}
      <Modal
        open={Boolean(previewPack)}
        onOpenChange={(v) => {
          if (!v) setPreviewPackId(null);
        }}
        title={previewPack?.title || ''}
        description={
          previewPack
            ? `${getPackItemCount(previewPack)} ${t.common.words} · ${previewPack.source}`
            : ''
        }
        maxWidth="max-w-2xl"
      >
        {previewPack ? (
          <div className="p-5 space-y-4">
            {previewPack.items_loaded === false || loadingPackIds.has(previewPack.id) ? (
              <LoadingState label={t.common.loading} />
            ) : (
              <div className="max-h-[50vh] overflow-y-auto divide-y divide-border border border-border rounded-[10px]">
                {previewPack.items.map((it, i) => (
                  <SnapshotWordRow key={`${previewPack.id}-${it.term}-${i}`} item={it} />
                ))}
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              {user &&
              previewPack.owner_id === user.id &&
              previewPack.author_label !== 'LexiFlow' ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-danger hover:text-danger"
                  onClick={() => setDeletingPack(previewPack)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t.vocabulary.unshareBtn}
                </Button>
              ) : (
                <span />
              )}
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setPreviewPackId(null)}>
                  {t.common.close}
                </Button>
                <Button
                  variant="primary"
                  disabled={Boolean(importingKey)}
                  onClick={() =>
                    void importPackIds({
                      key: previewPack.id,
                      title: previewPack.title,
                      packIds: [previewPack.id],
                      closeAfter: true,
                    })
                  }
                >
                  {importingKey === previewPack.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  {importingKey === previewPack.id
                    ? t.vocabulary.importingProgress
                    : t.vocabulary.importCopy}
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Publish snapshot modal */}
      <Modal
        open={publishOpen}
        onOpenChange={setPublishOpen}
        title={t.vocabulary.shareTitle}
        description={t.vocabulary.shareDesc}
      >
        <div className="p-5 space-y-4">
          {myPacks.length > 0 ? (
            <div className="space-y-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-text-secondary">
                  {t.vocabulary.shareTargetLabel}
                </span>
                <Select value={targetPackId} onChange={(e) => changeTarget(e.target.value)}>
                  {myPacks.map((p) => (
                    <option key={p.id} value={p.id}>
                      {t.vocabulary.shareTargetExisting}: {p.title} ({getPackItemCount(p)})
                    </option>
                  ))}
                  <option value="__new__">{t.vocabulary.shareTargetNew}</option>
                </Select>
              </label>
              {targetPackId !== '__new__' && otherMyPacks.length > 0 ? (
                <label className="flex items-start gap-2 text-xs text-text-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={absorbOthers}
                    onChange={(e) => setAbsorbOthers(e.target.checked)}
                    className="mt-0.5 rounded accent-primary"
                  />
                  <span>{fill(t.vocabulary.shareMergeOthers, { n: otherMyPacks.length })}</span>
                </label>
              ) : null}
              {mergePreview ? (
                <div className="px-3 py-2 rounded-[9px] bg-primary-soft text-primary text-xs font-medium">
                  {fill(t.vocabulary.shareDiffSummary, mergePreview)}
                </div>
              ) : null}
            </div>
          ) : null}
          <Input
            value={pubTitle}
            onChange={(e) => setPubTitle(e.target.value)}
            placeholder="Tên bộ từ chia sẻ"
          />
          <Textarea
            rows={2}
            value={pubDesc}
            onChange={(e) => setPubDesc(e.target.value)}
            placeholder="Mô tả ngắn gọn về chủ đề, trình độ..."
          />
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs text-text-secondary">
              <span>
                {t.vocabulary.selectToShare} ({selectedIds.size}/{items.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  if (selectedIds.size === items.length) {
                    setSelectedIds(new Set());
                  } else {
                    setSelectedIds(new Set(items.map((i) => i.id)));
                  }
                }}
                className="font-medium text-primary hover:underline"
              >
                {selectedIds.size === items.length
                  ? t.vocabulary.deselectAll
                  : t.vocabulary.selectAll}
              </button>
            </div>
            <div className="max-h-56 overflow-y-auto border border-border rounded-[10px] divide-y divide-border">
              {items.map((it) => {
                const checked = selectedIds.has(it.id);
                return (
                  <label
                    key={it.id}
                    className="flex items-center gap-3 px-3 py-2 text-xs cursor-pointer hover:bg-surface-secondary/60"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          if (checked) next.delete(it.id);
                          else next.add(it.id);
                          return next;
                        });
                      }}
                      className="rounded accent-primary"
                    />
                    <span className="font-medium text-text-primary">{it.term}</span>
                    <span className="text-text-secondary truncate">{it.meanings_vi.join(', ')}</span>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPublishOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button variant="primary" disabled={publishing} onClick={() => void handlePublish()}>
              {publishing
                ? t.vocabulary.publishing
                : targetPackId !== '__new__'
                  ? t.vocabulary.shareUpdateBtn
                  : t.vocabulary.publish}
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingPack)}
        onOpenChange={(v) => {
          if (!v) setDeletingPack(null);
        }}
        title={
          deletingPack
            ? `${t.vocabulary.unshareTitle} (${deletingPack.title})`
            : t.vocabulary.unshareTitle
        }
        description={t.vocabulary.unshareDesc}
        confirmLabel={t.vocabulary.unshareBtn}
        destructive
        onConfirm={handleDeletePack}
      />
    </div>
  );
}
