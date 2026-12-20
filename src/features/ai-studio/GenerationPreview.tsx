import { useState } from 'react';
import { AlertTriangle, Check, Trash2, Save, Pencil, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select, Textarea } from '@/components/ui/Input';
import type { AICandidateItem } from '@/core/domain/ai';
import type { VocabularyItem } from '@/core/domain/vocabulary';
import { inferCefrLevel, inferPrimaryTopic, isPhraseOrIdiom } from '@/core/services/SmartCategoryService';
import { useAppStore } from '@/stores/app.store';
import { useI18n } from '@/core/i18n/useI18n';

function toPreviewVocabStub(c: AICandidateItem): VocabularyItem {
  return {
    id: c.tempId,
    term: c.term,
    normalized_term: c.term.toLowerCase(),
    item_type: c.item_type,
    expression_type: c.expression_type,
    pos: c.pos,
    ipa: c.ipa,
    meanings_vi: c.meanings_vi,
    definition_en: c.definition_en,
    accepted_answers: c.accepted_answers,
    synonyms: c.synonyms,
    antonyms: c.antonyms,
    collocations: c.collocations,
    examples: c.examples,
    tags: c.tags,
    difficulty: c.difficulty,
    original_sentence: c.original_sentence || null,
    ai_generated: true,
    revision: 1,
    created_at: '',
    updated_at: '',
  };
}

export function GenerationPreview({
  candidates,
  usageText,
  droppedCount,
  defaultSetTitle,
  onChangeCandidates,
  onSaveSelected,
  onRegenerateOne,
  onCancel,
  saving,
}: {
  candidates: AICandidateItem[];
  usageText: string;
  droppedCount: number;
  defaultSetTitle: string;
  onChangeCandidates: (next: AICandidateItem[]) => void;
  onSaveSelected: (opts: { targetSetId: string | null; newSetTitle: string }) => Promise<void>;
  onRegenerateOne?: (cand: AICandidateItem) => Promise<void>;
  onCancel: () => void;
  saving: boolean;
}) {
  const sets = useAppStore((s) => s.sets);
  const { t } = useI18n();
  const [targetSetId, setTargetSetId] = useState<string>('');
  const [newSetTitle, setNewSetTitle] = useState(defaultSetTitle);
  const [editingTempId, setEditingTempId] = useState<string | null>(null);
  const [regenTempId, setRegenTempId] = useState<string | null>(null);

  const selectedCount = candidates.filter((c) => c.selected).length;
  const allSelected = candidates.length > 0 && selectedCount === candidates.length;
  const phraseCount = candidates.filter((c) => isPhraseOrIdiom(toPreviewVocabStub(c))).length;

  const updateOne = (tempId: string, patch: Partial<AICandidateItem>) => {
    onChangeCandidates(candidates.map((c) => (c.tempId === tempId ? { ...c, ...patch } : c)));
  };

  const removeOne = (tempId: string) => {
    onChangeCandidates(candidates.filter((c) => c.tempId !== tempId));
  };

  return (
    <div className="bg-surface border border-border rounded-card overflow-hidden animate-fade-in">
      <div className="p-4 border-b border-border bg-surface-secondary/50 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-semibold">
              {t.aiStudio.previewTitle} ({selectedCount}/{candidates.length})
            </h3>
            {phraseCount > 0 ? (
              <Badge tone="neutral">
                {phraseCount} {t.aiStudio.phrasesCountBadge}
              </Badge>
            ) : null}
            {usageText ? <Badge tone="primary">{usageText}</Badge> : null}
            {droppedCount > 0 ? <Badge tone="warning">-{droppedCount}</Badge> : null}
          </div>
          <p className="text-xs text-text-secondary">{t.aiStudio.previewDesc}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              onChangeCandidates(
                candidates.map((c) => ({ ...c, selected: allSelected ? !c.isDuplicate : true }))
              )
            }
          >
            {allSelected ? t.aiStudio.previewSelectNew : t.aiStudio.previewSelectAll}
          </Button>
          <Button size="sm" variant="secondary" onClick={onCancel}>
            {t.aiStudio.previewDiscard}
          </Button>
        </div>
      </div>

      {/* Candidate rows */}
      <div className="divide-y divide-border max-h-[60vh] overflow-y-auto">
        {candidates.map((c) => {
          const isEditing = editingTempId === c.tempId;
          const stub = toPreviewVocabStub(c);
          const cefr = inferCefrLevel(stub);
          const topic = inferPrimaryTopic(stub);

          return (
            <div key={c.tempId} className="p-4 space-y-2.5">
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={c.selected}
                  onChange={() => updateOne(c.tempId, { selected: !c.selected })}
                  aria-label={c.term}
                  className="mt-1 rounded accent-primary"
                />
                <div className="flex-1 min-w-0 space-y-1.5">
                  {isEditing ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <Input
                        value={c.term}
                        onChange={(e) => updateOne(c.tempId, { term: e.target.value })}
                        placeholder="Term"
                      />
                      <div className="grid grid-cols-3 gap-1.5">
                        <Input
                          value={c.ipa}
                          onChange={(e) => updateOne(c.tempId, { ipa: e.target.value })}
                          placeholder="/ipa/"
                        />
                        <Input
                          value={c.pos}
                          onChange={(e) => updateOne(c.tempId, { pos: e.target.value })}
                          placeholder="POS"
                        />
                        <Select
                          value={String(c.difficulty)}
                          onChange={(e) =>
                            updateOne(c.tempId, { difficulty: Number(e.target.value) })
                          }
                        >
                          <option value="2">B1 (2)</option>
                          <option value="3">B2 (3)</option>
                          <option value="4">C1 (4)</option>
                          <option value="5">C2 (5)</option>
                        </Select>
                      </div>
                      <Input
                        value={c.meanings_vi.join(', ')}
                        onChange={(e) =>
                          updateOne(c.tempId, {
                            meanings_vi: e.target.value
                              .split(/[,;]/)
                              .map((x) => x.trim())
                              .filter(Boolean),
                          })
                        }
                        placeholder="Nghĩa tiếng Việt (cách nhau dấu phẩy)"
                        className="sm:col-span-2"
                      />
                      <Input
                        value={c.definition_en}
                        onChange={(e) => updateOne(c.tempId, { definition_en: e.target.value })}
                        placeholder="English definition"
                        className="sm:col-span-2"
                      />
                      <Input
                        value={c.collocations.join(', ')}
                        onChange={(e) =>
                          updateOne(c.tempId, {
                            collocations: e.target.value
                              .split(',')
                              .map((x) => x.trim())
                              .filter(Boolean),
                          })
                        }
                        placeholder="Collocations"
                        className="sm:col-span-2"
                      />
                      <Textarea
                        rows={2}
                        value={c.examples[0]?.en || ''}
                        onChange={(e) => {
                          const nextEn = e.target.value;
                          const prev0 = c.examples[0];
                          updateOne(c.tempId, {
                            examples: [
                              { en: nextEn, vi: prev0?.vi || '', blank: prev0?.blank || c.term },
                              ...c.examples.slice(1),
                            ],
                          });
                        }}
                        placeholder="Example sentence (EN)"
                        className="sm:col-span-2"
                      />
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-sm text-text-primary">{c.term}</span>
                        {c.ipa ? (
                          <span className="font-mono text-xs text-text-secondary">{c.ipa}</span>
                        ) : null}
                        <Badge tone="neutral">{t.vocabulary.expressionTypes[c.expression_type]}</Badge>
                        {c.pos &&
                        c.pos.toLowerCase() !== c.expression_type.replace('_', ' ') ? (
                          <Badge tone="neutral">{c.pos}</Badge>
                        ) : null}
                        <Badge tone="primary">{cefr}</Badge>
                        <span className="px-2 py-0.5 rounded bg-surface-secondary text-[11px] text-text-secondary">
                          {t.vocabulary.topicLabels[topic]}
                        </span>
                        {c.isDuplicate ? (
                          <Badge tone={c.selected ? 'primary' : 'warning'}>
                            {c.selected
                              ? t.aiStudio.previewUpdateBadge
                              : t.aiStudio.previewDuplicate}
                          </Badge>
                        ) : null}
                      </div>
                      <div className="text-xs font-medium text-text-primary">
                        {c.meanings_vi.join(', ') || '—'}
                      </div>
                      {c.definition_en ? (
                        <div className="text-xs text-text-secondary">{c.definition_en}</div>
                      ) : null}
                      {c.usage_note ? (
                        <div className="text-[11px] text-text-secondary bg-surface-secondary/80 border border-border/70 px-2.5 py-1 rounded">
                          {c.usage_note}
                        </div>
                      ) : null}
                      {c.collocations.length > 0 ? (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {c.collocations.slice(0, 4).map((col, i) => (
                            <span
                              key={i}
                              className="px-2 py-0.5 rounded bg-surface-secondary text-[11px] text-text-secondary"
                            >
                              {col}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {c.original_sentence ? (
                        <div className="text-[11px] text-primary/90 bg-primary-soft/60 px-2.5 py-1 rounded">
                          &ldquo;{c.original_sentence}&rdquo;
                        </div>
                      ) : c.examples[0]?.en ? (
                        <div className="text-[11px] italic text-text-secondary">
                          &ldquo;{c.examples[0].en}&rdquo;
                        </div>
                      ) : null}
                    </>
                  )}

                  {c.isDuplicate && c.duplicateReason ? (
                    <div className="text-[11px] text-text-secondary">{c.duplicateReason}</div>
                  ) : null}
                  {c.validationWarnings.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {c.validationWarnings.map((w, i) => (
                        <span
                          key={i}
                          className="inline-flex items-center gap-1 text-[11px] text-warning bg-warning-soft px-2 py-0.5 rounded"
                        >
                          <AlertTriangle className="w-3 h-3" /> {w}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {onRegenerateOne ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t.common.refresh}
                      disabled={regenTempId === c.tempId}
                      onClick={async () => {
                        setRegenTempId(c.tempId);
                        try {
                          await onRegenerateOne(c);
                        } finally {
                          setRegenTempId(null);
                        }
                      }}
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${regenTempId === c.tempId ? 'animate-spin' : ''}`}
                      />
                    </Button>
                  ) : null}
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={isEditing ? t.common.done : t.common.edit}
                    onClick={() => setEditingTempId(isEditing ? null : c.tempId)}
                  >
                    {isEditing ? (
                      <Check className="w-3.5 h-3.5 text-success" />
                    ) : (
                      <Pencil className="w-3.5 h-3.5" />
                    )}
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={t.common.delete}
                    onClick={() => removeOne(c.tempId)}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-text-secondary hover:text-danger" />
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Save footer */}
      <div className="p-4 border-t border-border bg-surface-secondary/40 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <Select
            value={targetSetId}
            onChange={(e) => setTargetSetId(e.target.value)}
            className="w-60"
          >
            <option value="">{t.aiStudio.previewAutoClassify}</option>
            <option value="__new__">{t.aiStudio.previewNewCollection}</option>
            {sets.map((s) => (
              <option key={s.id} value={s.id}>
                {t.aiStudio.previewIntoCollection}: {s.title}
              </option>
            ))}
          </Select>
          {targetSetId === '__new__' ? (
            <Input
              value={newSetTitle}
              onChange={(e) => setNewSetTitle(e.target.value)}
              placeholder={t.vocabulary.collectionName}
              className="w-56"
            />
          ) : null}
        </div>

        <Button
          variant="primary"
          disabled={saving || selectedCount === 0}
          onClick={() =>
            void onSaveSelected({
              targetSetId: targetSetId === '__new__' || targetSetId === '' ? null : targetSetId,
              newSetTitle: targetSetId === '__new__' ? newSetTitle.trim() || defaultSetTitle : '',
            })
          }
        >
          <Save className="w-4 h-4" />
          {saving ? t.common.saving : `${t.aiStudio.previewSaveSelected} (${selectedCount})`}
        </Button>
      </div>
    </div>
  );
}
