import { useEffect, useState } from 'react';
import { Volume2, Pencil, Trash2, Sparkles, Save, X, ExternalLink, Folder, CheckCircle2 } from 'lucide-react';
import { Drawer } from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Textarea, Select } from '@/components/ui/Input';
import { ProgressBar } from '@/components/ui/Progress';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { useAppStore } from '@/stores/app.store';
import { useUIStore } from '@/stores/ui.store';
import { AudioEngine } from '@/features/practice/AudioEngine';
import { MODES_META } from '@/core/domain/practice';
import {
  deriveVerificationStatus,
  inferExpressionType,
  type VerifiableField,
} from '@/core/domain/vocabulary';
import { getSetIdsForItem } from '@/core/services/VocabularyService';
import { formatDateTime, formatRelativeDate } from '@/core/utils/date';
import { isValidHttpUrl } from '@/core/utils/normalize';
import { aiService } from '@/infrastructure/ai/AIService';
import { getErrorMessage } from '@/core/utils/errors';
import { useI18n } from '@/core/i18n/useI18n';

export function WordDetailDrawer() {
  const itemId = useUIStore((s) => s.detailItemId);
  const close = useUIStore((s) => s.closeWordDetail);
  const pushToast = useUIStore((s) => s.pushToast);
  const { t } = useI18n();

  const items = useAppStore((s) => s.items);
  const sets = useAppStore((s) => s.sets);
  const setLinks = useAppStore((s) => s.setLinks);
  const progressMap = useAppStore((s) => s.progressMap);
  const settings = useAppStore((s) => s.settings);
  const saveItem = useAppStore((s) => s.saveItem);
  const deleteItem = useAppStore((s) => s.deleteItem);
  const toggleItemInSet = useAppStore((s) => s.toggleItemInSet);
  const getAIRuntimeConfig = useAppStore((s) => s.getAIRuntimeConfig);

  const item = items.find((i) => i.id === itemId);
  const progress = item ? progressMap[item.id] : undefined;

  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [aiExplanation, setAiExplanation] = useState<string | null>(null);
  const [explaining, setExplaining] = useState(false);

  // Edit buffer
  const [term, setTerm] = useState('');
  const [ipa, setIpa] = useState('');
  const [pos, setPos] = useState('');
  const [meanings, setMeanings] = useState('');
  const [definitionEn, setDefinitionEn] = useState('');
  const [collocations, setCollocations] = useState('');
  const [synonyms, setSynonyms] = useState('');
  const [antonyms, setAntonyms] = useState('');
  const [exampleEn, setExampleEn] = useState('');
  const [exampleVi, setExampleVi] = useState('');
  const [difficulty, setDifficulty] = useState(3);
  const [originalSentence, setOriginalSentence] = useState('');
  const [usageNote, setUsageNote] = useState('');

  useEffect(() => {
    setEditing(false);
    setAiExplanation(item?.ai_explanation || null);
    if (item) {
      setTerm(item.term);
      setIpa(item.ipa);
      setPos(item.pos);
      setMeanings(item.meanings_vi.join(', '));
      setDefinitionEn(item.definition_en);
      setCollocations(item.collocations.join(', '));
      setSynonyms(item.synonyms.join(', '));
      setAntonyms(item.antonyms.join(', '));
      setExampleEn(item.examples[0]?.en || '');
      setExampleVi(item.examples[0]?.vi || '');
      setDifficulty(item.difficulty);
      setOriginalSentence(item.original_sentence || '');
      setUsageNote(item.usage_note || '');
    }
  }, [itemId, item]);

  if (!item) return null;

  const memberSetIds = new Set(getSetIdsForItem(item.id, setLinks));
  const totalAttempts = (progress?.correct || 0) + (progress?.wrong || 0);
  const accuracy = totalAttempts > 0 ? Math.round(((progress?.correct || 0) / totalAttempts) * 100) : null;

  let weakestModeLabel = '—';
  let lowestAcc = 101;
  if (progress?.mode_stats) {
    for (const [k, ms] of Object.entries(progress.mode_stats)) {
      if (!ms) continue;
      const tot = ms.correct + ms.wrong;
      if (tot === 0) continue;
      const a = Math.round((ms.correct / tot) * 100);
      if (a < lowestAcc && k in MODES_META) {
        lowestAcc = a;
        weakestModeLabel = `${MODES_META[k as keyof typeof MODES_META].label} (${a}%)`;
      }
    }
  }

  const allVerifiedFields: VerifiableField[] = [
    'pos',
    'ipa',
    'meanings_vi',
    'definition_en',
    'collocations',
    'synonyms',
    'antonyms',
    'examples',
  ];

  const exprType =
    item.expression_type ??
    inferExpressionType({ term: item.term, pos: item.pos, item_type: item.item_type });
  const verificationStatus = deriveVerificationStatus(item);

  const handleSaveEdit = async () => {
    if (!term.trim()) {
      pushToast('Từ tiếng Anh không được để trống.', 'warning');
      return;
    }
    const splitCsv = (v: string) => v.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
    const updatedExamples = exampleEn.trim()
      ? [{ en: exampleEn.trim(), vi: exampleVi.trim(), blank: term.trim() }, ...item.examples.slice(1)]
      : item.examples;
    const cleanTerm = term.trim();
    const cleanPos = pos.trim();
    const nextExprType = inferExpressionType({
      term: cleanTerm,
      pos: cleanPos,
      item_type: cleanTerm.includes(' ') ? 'phrase' : 'word',
    });

    await saveItem({
      ...item,
      term: cleanTerm,
      item_type:
        nextExprType === 'structure'
          ? 'structure'
          : cleanTerm.includes(' ')
            ? 'phrase'
            : 'word',
      expression_type: nextExprType,
      ipa: ipa.trim(),
      pos: cleanPos,
      meanings_vi: splitCsv(meanings).length ? splitCsv(meanings) : ['(chưa có nghĩa)'],
      definition_en: definitionEn.trim(),
      usage_note: usageNote.trim() || null,
      collocations: splitCsv(collocations),
      synonyms: splitCsv(synonyms),
      antonyms: splitCsv(antonyms),
      examples: updatedExamples,
      difficulty,
      original_sentence: originalSentence.trim() || null,
      verification_status: 'human_verified',
      verified_fields: allVerifiedFields,
      confidence: null,
      ai_meta: {
        generated_by: item.ai_meta?.generated_by || (item.ai_generated ? 'ai' : 'manual'),
        provider: item.ai_meta?.provider,
        model: item.ai_meta?.model,
        prompt_version: item.ai_meta?.prompt_version,
        generated_at: item.ai_meta?.generated_at,
        review_status: 'verified',
        verification_status: 'human_verified',
        verified_fields: allVerifiedFields,
        confidence: null,
      },
    });
    setEditing(false);
    pushToast('Đã cập nhật từ vựng.', 'success');
  };

  const handleExplainAI = async () => {
    setExplaining(true);
    try {
      const text = await aiService.explainWord(item, getAIRuntimeConfig());
      setAiExplanation(text);
      await saveItem({
        ...item,
        ai_explanation: text,
      });
    } catch (err) {
      pushToast(getErrorMessage(err, t.common.errorTitle), 'error');
    } finally {
      setExplaining(false);
    }
  };

  const handleMarkVerified = async () => {
    await saveItem({
      ...item,
      verification_status: 'human_verified',
      verified_fields: allVerifiedFields,
      confidence: null,
      ai_meta: {
        generated_by: item.ai_meta?.generated_by || (item.ai_generated ? 'ai' : 'manual'),
        provider: item.ai_meta?.provider,
        model: item.ai_meta?.model,
        prompt_version: item.ai_meta?.prompt_version,
        generated_at: item.ai_meta?.generated_at,
        review_status: 'verified',
        verification_status: 'human_verified',
        verified_fields: allVerifiedFields,
        confidence: null,
      },
    });
    pushToast(t.vocabulary.detailVerified, 'success');
  };

  return (
    <>
      <Drawer
        open={Boolean(itemId)}
        onOpenChange={(v) => {
          if (!v) close();
        }}
        title={item.term}
        subtitle={[item.ipa, item.pos, t.vocabulary.expressionTypes[exprType]].filter(Boolean).join(' · ')}
        headerActions={
          <>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Phát âm"
              onClick={() => AudioEngine.speak(item.term, false, settings.speechRate)}
            >
              <Volume2 className="w-4 h-4 text-primary" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={editing ? 'Hủy chỉnh sửa' : 'Chỉnh sửa'}
              onClick={() => setEditing((v) => !v)}
            >
              {editing ? <X className="w-4 h-4" /> : <Pencil className="w-4 h-4" />}
            </Button>
          </>
        }
      >
        <div className="p-5 space-y-6">
          {editing ? (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs text-text-secondary">Term</span>
                  <Input value={term} onChange={(e) => setTerm(e.target.value)} />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-text-secondary">IPA</span>
                  <Input value={ipa} onChange={(e) => setIpa(e.target.value)} placeholder="/.../" />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs text-text-secondary">Part of speech</span>
                  <Input value={pos} onChange={(e) => setPos(e.target.value)} placeholder="verb, noun..." />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-text-secondary">Difficulty (1–5)</span>
                  <Select value={String(difficulty)} onChange={(e) => setDifficulty(Number(e.target.value))}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </Select>
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-xs text-text-secondary">Nghĩa tiếng Việt (dấu phẩy)</span>
                <Input value={meanings} onChange={(e) => setMeanings(e.target.value)} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-text-secondary">English definition</span>
                <Textarea rows={2} value={definitionEn} onChange={(e) => setDefinitionEn(e.target.value)} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-text-secondary">Collocations (dấu phẩy)</span>
                <Input value={collocations} onChange={(e) => setCollocations(e.target.value)} />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs text-text-secondary">Synonyms</span>
                  <Input value={synonyms} onChange={(e) => setSynonyms(e.target.value)} />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-text-secondary">Antonyms</span>
                  <Input value={antonyms} onChange={(e) => setAntonyms(e.target.value)} />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-xs text-text-secondary">Example (EN)</span>
                <Textarea rows={2} value={exampleEn} onChange={(e) => setExampleEn(e.target.value)} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-text-secondary">Example (VI)</span>
                <Input value={exampleVi} onChange={(e) => setExampleVi(e.target.value)} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-text-secondary">{t.vocabulary.detailUsageNote}</span>
                <Textarea rows={2} value={usageNote} onChange={(e) => setUsageNote(e.target.value)} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-text-secondary">{t.vocabulary.detailOriginalCtx}</span>
                <Textarea rows={2} value={originalSentence} onChange={(e) => setOriginalSentence(e.target.value)} />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" onClick={() => setEditing(false)}>
                  {t.common.cancel}
                </Button>
                <Button variant="primary" onClick={() => void handleSaveEdit()}>
                  <Save className="w-3.5 h-3.5" />
                  {t.vocabulary.detailSaveChanges}
                </Button>
              </div>
            </div>
          ) : (
            <>
              {/* Basic meanings & definition */}
              <section className="space-y-2">
                <div className="text-base font-medium text-primary">
                  {item.meanings_vi.join(' · ')}
                </div>
                {item.definition_en ? (
                  <p className="text-sm text-text-secondary leading-relaxed">{item.definition_en}</p>
                ) : null}
                {item.usage_note ? (
                  <div className="p-2.5 rounded-[9px] bg-surface-secondary border border-border text-xs text-text-primary leading-relaxed">
                    <span className="font-semibold text-text-secondary mr-1.5">
                      {t.vocabulary.detailUsageNote}:
                    </span>
                    {item.usage_note}
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <Badge tone={progress?.status === 'known' ? 'success' : progress?.status === 'learning' ? 'primary' : 'neutral'}>
                    {t.common.status[progress?.status || 'new']}
                  </Badge>
                  <Badge tone="neutral">{t.vocabulary.expressionTypes[exprType]}</Badge>
                  {item.sense_label ? <Badge tone="neutral">{item.sense_label}</Badge> : null}
                  <Badge tone="neutral">{item.difficulty}/5</Badge>
                  {verificationStatus === 'human_verified' ? (
                    <Badge tone="success">
                      <CheckCircle2 className="w-3 h-3" /> {t.vocabulary.verificationStatuses.human_verified}
                    </Badge>
                  ) : verificationStatus === 'ai_audited' ? (
                    <Badge tone="primary">
                      <CheckCircle2 className="w-3 h-3" /> {t.vocabulary.verificationStatuses.ai_audited}
                    </Badge>
                  ) : (
                    <Badge tone="warning">{t.vocabulary.verificationStatuses.unverified}</Badge>
                  )}
                </div>
              </section>

              {/* Meaning & Usage */}
              {(item.collocations.length > 0 || item.synonyms.length > 0 || item.antonyms.length > 0) ? (
                <section className="space-y-3 pt-4 border-t border-border">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                    {t.vocabulary.detailMeaningUsage}
                  </h4>
                  {item.collocations.length > 0 ? (
                    <div className="space-y-1.5">
                      <div className="text-xs text-text-secondary">{t.vocabulary.detailCollocations}</div>
                      <div className="flex flex-wrap gap-1.5">
                        {item.collocations.map((c, i) => (
                          <span key={i} className="px-2.5 py-1 rounded-[8px] bg-surface-secondary border border-border text-xs font-medium">
                            {c}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {item.synonyms.length > 0 ? (
                    <div className="text-xs">
                      <span className="text-text-secondary mr-2">{t.vocabulary.detailSynonyms}:</span>
                      <span className="text-text-primary font-medium">{item.synonyms.join(', ')}</span>
                    </div>
                  ) : null}
                  {item.antonyms.length > 0 ? (
                    <div className="text-xs">
                      <span className="text-text-secondary mr-2">{t.vocabulary.detailAntonyms}:</span>
                      <span className="text-text-primary font-medium">{item.antonyms.join(', ')}</span>
                    </div>
                  ) : null}
                </section>
              ) : null}

              {/* Examples & Original context */}
              {(item.examples.length > 0 || item.original_sentence) ? (
                <section className="space-y-2.5 pt-4 border-t border-border">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                    {t.vocabulary.detailExamples}
                  </h4>
                  {item.original_sentence ? (
                    <div className="p-3 rounded-[10px] bg-primary-soft border border-primary/20 space-y-1">
                      <div className="text-[11px] font-medium text-primary">{t.vocabulary.detailOriginalCtx}</div>
                      <p className="text-xs text-text-primary leading-relaxed">&ldquo;{item.original_sentence}&rdquo;</p>
                    </div>
                  ) : null}
                  {item.examples.map((ex, i) => (
                    <div key={i} className="p-3 rounded-[10px] bg-surface-secondary space-y-1">
                      <p className="text-sm text-text-primary leading-relaxed">{ex.en}</p>
                      {ex.vi ? <p className="text-xs text-text-secondary">{ex.vi}</p> : null}
                    </div>
                  ))}
                </section>
              ) : null}

              {/* On-demand Explain with AI (PRD §37.1) */}
              <section className="space-y-2.5 pt-4 border-t border-border">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                    {t.vocabulary.detailExplainTitle}
                  </h4>
                  <Button size="sm" variant="secondary" disabled={explaining} onClick={() => void handleExplainAI()}>
                    <Sparkles className="w-3.5 h-3.5 text-primary" />
                    {explaining
                      ? t.common.loading
                      : aiExplanation
                        ? t.vocabulary.detailExplainRefresh
                        : t.vocabulary.detailExplainBtn}
                  </Button>
                </div>
                {aiExplanation ? (
                  <div className="p-3.5 rounded-[10px] bg-surface-secondary border border-border text-xs text-text-primary whitespace-pre-line leading-relaxed">
                    {aiExplanation}
                  </div>
                ) : null}
              </section>

              {/* Learning info */}
              <section className="space-y-3 pt-4 border-t border-border">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                  {t.vocabulary.detailLearning}
                </h4>
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-text-secondary">{t.vocabulary.cols.mastery}</span>
                    <span className="font-mono font-medium">{progress?.mastery ?? 0}%</span>
                  </div>
                  <ProgressBar value={progress?.mastery ?? 0} tone={(progress?.mastery ?? 0) >= 80 ? 'success' : 'primary'} />
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="p-2.5 rounded-[9px] bg-surface-secondary">
                    <div className="text-text-secondary">{t.vocabulary.detailAttempts}</div>
                    <div className="font-mono font-medium mt-0.5">
                      {totalAttempts} {accuracy !== null ? `(${accuracy}%)` : ''}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-[9px] bg-surface-secondary">
                    <div className="text-text-secondary">{t.vocabulary.detailStreak}</div>
                    <div className="font-mono font-medium mt-0.5">{progress?.streak ?? 0}</div>
                  </div>
                  <div className="p-2.5 rounded-[9px] bg-surface-secondary">
                    <div className="text-text-secondary">{t.vocabulary.detailNextReview}</div>
                    <div className="font-medium mt-0.5">{formatRelativeDate(progress?.next_review)}</div>
                  </div>
                  <div className="p-2.5 rounded-[9px] bg-surface-secondary">
                    <div className="text-text-secondary">{t.vocabulary.detailWeakestMode}</div>
                    <div className="font-medium mt-0.5 truncate">{weakestModeLabel}</div>
                  </div>
                </div>
              </section>

              {/* Collections assignment (M:N) */}
              <section className="space-y-2.5 pt-4 border-t border-border">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-text-secondary flex items-center gap-1.5">
                  <Folder className="w-3.5 h-3.5" /> {t.vocabulary.tabs.collections}
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {sets.map((s) => {
                    const active = memberSetIds.has(s.id);
                    return (
                      <button
                        key={s.id}
                        onClick={() => void toggleItemInSet(s.id, item.id, !active)}
                        className={`px-2.5 py-1 rounded-[8px] border text-xs font-medium transition-ui ${
                          active
                            ? 'bg-primary-soft border-primary text-primary'
                            : 'bg-surface border-border text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        {active ? '✓ ' : '+ '}
                        {s.title}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Source info */}
              <section className="space-y-1.5 pt-4 border-t border-border text-xs text-text-secondary">
                <h4 className="font-semibold uppercase tracking-wider text-[11px] pb-1">{t.vocabulary.detailSource}</h4>
                <div>{t.vocabulary.detailSourceLabel}: <span className="text-text-primary">{item.source_title || item.source_type || 'Manual'}</span></div>
                {item.source_url && isValidHttpUrl(item.source_url) ? (
                  <a
                    href={item.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-primary hover:underline"
                  >
                    {t.vocabulary.detailOpenSource} <ExternalLink className="w-3 h-3" />
                  </a>
                ) : null}
                <div>{t.vocabulary.detailAddedAt}: <span className="font-mono">{formatDateTime(item.created_at)}</span></div>
                <div>{t.vocabulary.detailCreatedBy}: <span>{item.ai_generated ? `AI (${item.ai_meta?.model || 'AI'})` : t.vocabulary.detailSourceLabel}</span></div>
                {verificationStatus !== 'human_verified' ? (
                  <div className="pt-2">
                    <Button size="sm" variant="outline" onClick={() => void handleMarkVerified()}>
                      <CheckCircle2 className="w-3.5 h-3.5 text-success" />
                      {t.vocabulary.detailMarkVerified}
                    </Button>
                  </div>
                ) : null}
              </section>

              {/* Danger zone */}
              <div className="pt-4 border-t border-border flex items-center justify-between">
                <Button size="sm" variant="ghost" className="text-danger hover:text-danger" onClick={() => setConfirmDelete(true)}>
                  <Trash2 className="w-3.5 h-3.5" />
                  {t.common.delete}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                  <Pencil className="w-3.5 h-3.5" />
                  {t.common.edit}
                </Button>
              </div>
            </>
          )}
        </div>
      </Drawer>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t.vocabulary.deleteTitle}
        description={t.vocabulary.deleteDesc}
        confirmLabel={t.common.delete}
        destructive
        onConfirm={async () => {
          await deleteItem(item.id);
          close();
          pushToast(`Đã xóa "${item.term}".`, 'info');
        }}
      />
    </>
  );
}
