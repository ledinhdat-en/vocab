import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Globe, RefreshCw, Eye, Download, Share2, Search, Trash2 } from 'lucide-react';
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
import type { CommunityPack } from '@/core/domain/collection';
import { createManualVocabularyItem, detectDuplicates } from '@/core/services/VocabularyService';
import { getErrorMessage } from '@/core/utils/errors';
import { normalizeAnswer } from '@/core/utils/normalize';
import { useI18n } from '@/core/i18n/useI18n';

const fill = (tpl: string, vars: Record<string, string | number>) =>
  tpl.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));

export function CommunityTab({ onImported }: { onImported: () => void }) {
  const user = useAppStore((s) => s.user);
  const items = useAppStore((s) => s.items);
  const getUsername = useAppStore((s) => s.getUsername);
  const saveBatchItems = useAppStore((s) => s.saveBatchItems);
  const pushToast = useUIStore((s) => s.pushToast);
  const { t } = useI18n();

  const [search, setSearch] = useState('');
  const [previewPack, setPreviewPack] = useState<CommunityPack | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [pubTitle, setPubTitle] = useState('');
  const [pubDesc, setPubDesc] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [publishing, setPublishing] = useState(false);
  const [targetPackId, setTargetPackId] = useState<string>('__new__');
  const [absorbOthers, setAbsorbOthers] = useState(false);
  const [deletingPack, setDeletingPack] = useState<CommunityPack | null>(null);

  const query = useQuery({
    queryKey: ['community_packs'],
    queryFn: async () => {
      const client = getSupabaseClient();
      if (!client) throw new Error('Supabase chưa được cấu hình.');
      const repo = new RemoteVocabularyRepository(client);
      return repo.fetchCommunityPacks();
    },
    staleTime: 60_000,
    retry: 1,
  });

  const filteredPacks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = query.data || [];
    if (!q) return list;
    return list.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.author_label.toLowerCase().includes(q)
    );
  }, [query.data, search]);

  // Personal packs owned by the signed-in user (exclude curated LexiFlow library packs from auto-merge!)
  const myPacks = useMemo(
    () =>
      (query.data || [])
        .filter((p) => user && p.owner_id === user.id && p.author_label !== 'LexiFlow')
        .sort((a, b) => b.items.length - a.items.length),
    [query.data, user]
  );
  const otherMyPacks = myPacks.filter((p) => p.id !== targetPackId);

  const mergePreview = useMemo(() => {
    if (targetPackId === '__new__') return null;
    const target = myPacks.find((p) => p.id === targetPackId);
    if (!target) return null;
    const keys = new Set<string>();
    const sources = absorbOthers ? [target, ...otherMyPacks] : [target];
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

  const handleImportPack = async (pack: CommunityPack) => {
    const fresh = [];
    let skipped = 0;
    for (const snap of pack.items) {
      const dupes = detectDuplicates(snap.term, snap.pos, items);
      if (dupes.length > 0) {
        skipped += 1;
        continue;
      }
      fresh.push(
        createManualVocabularyItem({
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
          sourceTitle: pack.title,
          sourceType: 'community',
          aiGenerated: false,
          aiMeta: { generated_by: 'community', review_status: 'unreviewed' },
        })
      );
    }

    if (fresh.length === 0) {
      pushToast('Tất cả từ trong bộ này đã có sẵn trong kho của bạn.', 'info');
      return;
    }
    await saveBatchItems(fresh, null, pack.title);
    pushToast(`Đã nhập bản sao +${fresh.length} từ mới (bỏ qua ${skipped} từ trùng).`, 'success');
    setPreviewPack(null);
    onImported();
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
        void query.refetch();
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
      void query.refetch();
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
      if (previewPack?.id === deletingPack.id) {
        setPreviewPack(null);
      }
      setDeletingPack(null);
      pushToast(t.vocabulary.unshareDoneToast, 'success');
      void query.refetch();
    } catch (err) {
      pushToast(getErrorMessage(err, t.common.errorTitle), 'error');
    }
  };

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
          <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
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
          onRetry={() => void query.refetch()}
        />
      ) : filteredPacks.length === 0 ? (
        <EmptyState
          icon={<Globe className="w-5 h-5" />}
          title={t.vocabulary.communityEmptyTitle}
          description={t.vocabulary.communityEmptyDesc}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPacks.map((pack) => (
            <div
              key={pack.id}
              className="bg-surface border border-border rounded-card p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold">{pack.title}</h3>
                  <div className="flex items-center gap-1 shrink-0">
                    {user && pack.owner_id === user.id && pack.author_label !== 'LexiFlow' ? (
                      <Badge tone="success">{t.vocabulary.ownPackBadge}</Badge>
                    ) : null}
                    <Badge tone="primary">{pack.items.length} từ</Badge>
                  </div>
                </div>
                {pack.description ? (
                  <p className="text-xs text-text-secondary line-clamp-2">{pack.description}</p>
                ) : null}
                <div className="text-[11px] text-text-secondary">{pack.source}</div>
                <div className="flex flex-wrap gap-1 pt-1">
                  {pack.items.slice(0, 4).map((it, i) => (
                    <span key={i} className="px-2 py-0.5 rounded bg-surface-secondary text-[11px]">
                      {it.term}
                    </span>
                  ))}
                  {pack.items.length > 4 ? (
                    <span className="text-[11px] text-text-secondary">+{pack.items.length - 4}</span>
                  ) : null}
                </div>
              </div>
              <div className="flex gap-2 pt-3 border-t border-border">
                <Button size="sm" variant="secondary" className="flex-1" onClick={() => setPreviewPack(pack)}>
                  <Eye className="w-3.5 h-3.5" />
                  {t.common.preview}
                </Button>
                <Button size="sm" variant="primary" className="flex-1" onClick={() => void handleImportPack(pack)}>
                  <Download className="w-3.5 h-3.5" />
                  {t.vocabulary.importCopy}
                </Button>
                {user && pack.owner_id === user.id ? (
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
          ))}
        </div>
      )}

      {/* Preview pack modal */}
      <Modal
        open={Boolean(previewPack)}
        onOpenChange={(v) => {
          if (!v) setPreviewPack(null);
        }}
        title={previewPack?.title || ''}
        description={previewPack ? `${previewPack.items.length} từ · ${previewPack.source}` : ''}
        maxWidth="max-w-2xl"
      >
        {previewPack ? (
          <div className="p-5 space-y-4">
            <div className="max-h-[50vh] overflow-y-auto divide-y divide-border border border-border rounded-[10px]">
              {previewPack.items.map((it, i) => (
                <div key={i} className="p-3 flex items-start justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-sm text-text-primary">
                      {it.term}{' '}
                      <span className="font-mono text-xs font-normal text-text-secondary">{it.ipa}</span>
                    </div>
                    <div className="text-text-secondary mt-0.5">{it.meanings_vi.join(', ')}</div>
                    {it.usage_note ? (
                      <div className="text-[11px] text-primary/90 mt-1">{it.usage_note}</div>
                    ) : null}
                  </div>
                  <Badge tone="neutral">{it.pos || it.item_type}</Badge>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              {user && previewPack.owner_id === user.id ? (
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
                <Button variant="secondary" onClick={() => setPreviewPack(null)}>
                  {t.common.close}
                </Button>
                <Button variant="primary" onClick={() => void handleImportPack(previewPack)}>
                  <Download className="w-3.5 h-3.5" />
                  {t.vocabulary.importCopy}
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
                <span className="text-xs font-medium text-text-secondary">{t.vocabulary.shareTargetLabel}</span>
                <Select value={targetPackId} onChange={(e) => changeTarget(e.target.value)}>
                  {myPacks.map((p) => (
                    <option key={p.id} value={p.id}>
                      {t.vocabulary.shareTargetExisting}: {p.title} ({p.items.length})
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
          <Input value={pubTitle} onChange={(e) => setPubTitle(e.target.value)} placeholder="Tên bộ từ chia sẻ" />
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
                {selectedIds.size === items.length ? t.vocabulary.deselectAll : t.vocabulary.selectAll}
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
          deletingPack ? `${t.vocabulary.unshareTitle} (${deletingPack.title})` : t.vocabulary.unshareTitle
        }
        description={t.vocabulary.unshareDesc}
        confirmLabel={t.vocabulary.unshareBtn}
        destructive
        onConfirm={handleDeletePack}
      />
    </div>
  );
}
