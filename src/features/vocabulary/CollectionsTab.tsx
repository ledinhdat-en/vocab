import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FolderPlus, Folder, Play, Download, Trash2, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input, Textarea } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Dialog';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState } from '@/components/common/States';
import { useAppStore } from '@/stores/app.store';
import { usePracticeStore } from '@/stores/practice.store';
import { useUIStore } from '@/stores/ui.store';
import { getItemIdsForSet } from '@/core/services/VocabularyService';
import { downloadTextFile, exportItemsToCsv } from '@/core/services/ExportService';
import { useI18n } from '@/core/i18n/useI18n';

export function CollectionsTab({ onSelectCollection }: { onSelectCollection: (setId: string) => void }) {
  const navigate = useNavigate();
  const sets = useAppStore((s) => s.sets);
  const items = useAppStore((s) => s.items);
  const setLinks = useAppStore((s) => s.setLinks);
  const progressMap = useAppStore((s) => s.progressMap);
  const createSet = useAppStore((s) => s.createSet);
  const deleteSet = useAppStore((s) => s.deleteSet);
  const startNew = usePracticeStore((s) => s.startNew);
  const pushToast = useUIStore((s) => s.pushToast);
  const { t } = useI18n();

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [deletingSetId, setDeletingSetId] = useState<string | null>(null);

  const handleCreate = async () => {
    if (!title.trim()) {
      pushToast('Vui lòng nhập tên collection.', 'warning');
      return;
    }
    await createSet(title.trim(), description.trim(), 'Personal');
    setTitle('');
    setDescription('');
    setCreateOpen(false);
    pushToast('Đã tạo collection mới.', 'success');
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-base font-semibold">{t.vocabulary.collectionsTitle} ({sets.length})</h2>
          <p className="text-xs text-text-secondary">{t.vocabulary.collectionsDesc}</p>
        </div>
        <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
          <FolderPlus className="w-4 h-4" />
          {t.vocabulary.newCollection}
        </Button>
      </div>

      {sets.length === 0 ? (
        <EmptyState
          icon={<Folder className="w-5 h-5" />}
          title={t.vocabulary.noCollectionsTitle}
          description={t.vocabulary.noCollectionsDesc}
          action={
            <Button variant="primary" onClick={() => setCreateOpen(true)}>
              {t.vocabulary.createFirstCollection}
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {sets.map((s) => {
            const ids = getItemIdsForSet(s.id, setLinks);
            const members = items.filter((i) => ids.has(i.id));
            const knownCount = members.filter((i) => progressMap[i.id]?.status === 'known').length;
            return (
              <div
                key={s.id}
                className="bg-surface border border-border rounded-card p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Folder className="w-4 h-4 text-primary shrink-0" />
                      <h3 className="text-sm font-semibold truncate">{s.title}</h3>
                    </div>
                    <span className="text-xs font-mono text-text-secondary shrink-0">
                      {members.length} {t.common.words}
                    </span>
                  </div>
                  {s.description ? (
                    <p className="text-xs text-text-secondary line-clamp-2">{s.description}</p>
                  ) : (
                    <p className="text-xs text-text-secondary/70">{s.source || 'Personal collection'}</p>
                  )}
                  <div className="text-[11px] text-text-secondary pt-1">
                    {t.vocabulary.knownOf}: <strong className="text-text-primary">{knownCount}</strong>/{members.length}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-border">
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={members.length === 0}
                      onClick={() => {
                        const ok = startNew({
                          modeOverride: 'collection',
                          collectionItemIds: ids,
                        });
                        if (ok) navigate('/practice');
                      }}
                    >
                      <Play className="w-3.5 h-3.5" />
                      {t.vocabulary.studyShort}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      title="Xuất CSV collection này"
                      aria-label="Xuất CSV"
                      onClick={() => {
                        const csv = exportItemsToCsv(members, progressMap);
                        downloadTextFile(`${s.title.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}.csv`, csv, 'text/csv');
                      }}
                    >
                      <Download className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      title="Xóa collection"
                      aria-label="Xóa collection"
                      onClick={() => setDeletingSetId(s.id)}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-text-secondary hover:text-danger" />
                    </Button>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => onSelectCollection(s.id)}>
                    {t.vocabulary.viewWords}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={createOpen} onOpenChange={setCreateOpen} title={t.vocabulary.newCollection} maxWidth="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleCreate();
          }}
          className="p-5 space-y-4"
        >
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-text-secondary">{t.vocabulary.collectionName}</span>
            <Input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-text-secondary">{t.vocabulary.collectionDesc}</span>
            <Textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" variant="primary">
              {t.vocabulary.createCollection}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingSetId)}
        onOpenChange={(v) => {
          if (!v) setDeletingSetId(null);
        }}
        title={t.vocabulary.deleteCollectionTitle}
        description={t.vocabulary.deleteCollectionDesc}
        confirmLabel={t.common.delete}
        destructive
        onConfirm={async () => {
          if (!deletingSetId) return;
          await deleteSet(deletingSetId);
          setDeletingSetId(null);
          pushToast('Đã xóa collection.', 'info');
        }}
      />
    </div>
  );
}
