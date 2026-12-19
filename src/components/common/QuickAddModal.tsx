import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Sparkles, Plus, ExternalLink } from 'lucide-react';
import { Modal } from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { useUIStore } from '@/stores/ui.store';
import { useAppStore } from '@/stores/app.store';
import { createManualVocabularyItem, detectDuplicates } from '@/core/services/VocabularyService';
import { useI18n } from '@/core/i18n/useI18n';

export function QuickAddModal() {
  const open = useUIStore((s) => s.quickAddOpen);
  const initialTerm = useUIStore((s) => s.quickAddInitialTerm);
  const closeQuickAdd = useUIStore((s) => s.closeQuickAdd);
  const openWordDetail = useUIStore((s) => s.openWordDetail);
  const pushToast = useUIStore((s) => s.pushToast);

  const items = useAppStore((s) => s.items);
  const sets = useAppStore((s) => s.sets);
  const saveItem = useAppStore((s) => s.saveItem);
  const toggleItemInSet = useAppStore((s) => s.toggleItemInSet);
  const navigate = useNavigate();
  const { t } = useI18n();

  const [term, setTerm] = useState('');
  const [meaning, setMeaning] = useState('');
  const [collectionId, setCollectionId] = useState('');
  const [sourceTitle, setSourceTitle] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setTerm(initialTerm || '');
      setMeaning('');
      setCollectionId(sets[0]?.id || '');
      setSourceTitle('');
    }
  }, [open, initialTerm, sets]);

  const duplicates = useMemo(
    () => (term.trim() ? detectDuplicates(term, undefined, items) : []),
    [term, items]
  );

  const handleAdd = async (goEnrich: boolean) => {
    const clean = term.trim();
    if (!clean) {
      pushToast(t.quickAdd.termRequired, 'warning');
      return;
    }
    setSaving(true);
    try {
      const meanings = meaning
        .split(/[,;]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const newItem = createManualVocabularyItem({
        term: clean,
        meaningsVi: meanings,
        sourceTitle: sourceTitle.trim() || undefined,
        sourceType: 'manual',
        forceNewId: duplicates.length > 0,
      });
      await saveItem(newItem, collectionId ? [collectionId] : []);
      pushToast(t.quickAdd.savedToast, 'success');
      closeQuickAdd();
      if (goEnrich) {
        navigate(`/ai-studio?tab=enrich&term=${encodeURIComponent(clean)}`);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={(v) => {
        if (!v) closeQuickAdd();
      }}
      title={t.quickAdd.title}
      description={t.quickAdd.desc}
      maxWidth="max-w-md"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleAdd(false);
        }}
        className="p-5 space-y-4"
      >
        <div className="space-y-1.5">
          <label htmlFor="qa-term" className="text-xs font-medium text-text-secondary">
            {t.quickAdd.termLabel} <span className="text-danger">*</span>
          </label>
          <Input
            id="qa-term"
            autoFocus
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder={t.quickAdd.termPlaceholder}
          />
        </div>

        {duplicates.length > 0 ? (
          <div className="p-3 rounded-[10px] bg-warning-soft border border-warning/30 space-y-2 text-xs">
            <div className="flex items-start gap-2 text-warning font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{duplicates[0]!.reason}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const id = duplicates[0]!.item.id;
                  closeQuickAdd();
                  openWordDetail(id);
                }}
              >
                <ExternalLink className="w-3 h-3" />
                {t.quickAdd.openExisting}
              </Button>
              {collectionId ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    await toggleItemInSet(collectionId, duplicates[0]!.item.id, true);
                    pushToast(t.quickAdd.addedToCollectionToast, 'success');
                    closeQuickAdd();
                  }}
                >
                  {t.quickAdd.addToCollection}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label htmlFor="qa-meaning" className="text-xs font-medium text-text-secondary">
            {t.quickAdd.meaningLabel}{' '}
            <span className="font-normal opacity-75">({t.common.optional})</span>
          </label>
          <Input
            id="qa-meaning"
            value={meaning}
            onChange={(e) => setMeaning(e.target.value)}
            placeholder={t.quickAdd.meaningPlaceholder}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label htmlFor="qa-collection" className="text-xs font-medium text-text-secondary">
              {t.quickAdd.collectionLabel}
            </label>
            <Select
              id="qa-collection"
              value={collectionId}
              onChange={(e) => setCollectionId(e.target.value)}
            >
              <option value="">({t.common.none})</option>
              {sets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="qa-source" className="text-xs font-medium text-text-secondary">
              {t.quickAdd.sourceLabel}{' '}
              <span className="font-normal opacity-75">({t.common.optional})</span>
            </label>
            <Input
              id="qa-source"
              value={sourceTitle}
              onChange={(e) => setSourceTitle(e.target.value)}
              placeholder={t.quickAdd.sourcePlaceholder}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border">
          <Button variant="secondary" disabled={saving} onClick={() => void handleAdd(true)}>
            <Sparkles className="w-3.5 h-3.5 text-primary" />
            {t.quickAdd.addAndEnrich}
          </Button>
          <Button type="submit" variant="primary" disabled={saving}>
            <Plus className="w-3.5 h-3.5" />
            {duplicates.length > 0 ? t.quickAdd.saveNewSense : t.quickAdd.add}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
