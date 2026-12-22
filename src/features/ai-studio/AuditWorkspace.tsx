import { useMemo, useState } from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  Sparkles,
  CheckCircle2,
  ArrowRight,
  Save,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import type { AIAuditDiffEntry } from '@/core/domain/ai';
import {
  deriveVerificationStatus,
  EXPRESSION_TYPES,
  type VerifiableField,
  type VocabularyItem,
} from '@/core/domain/vocabulary';
import {
  repairVocabularyItemLabels,
  summarizeDatasetHealth,
} from '@/core/services/VocabQualityService';
import { normalizeAnswer } from '@/core/utils/normalize';
import { getErrorMessage } from '@/core/utils/errors';
import { aiService } from '@/infrastructure/ai/AIService';
import { useAppStore } from '@/stores/app.store';
import { useUIStore } from '@/stores/ui.store';
import { useI18n } from '@/core/i18n/useI18n';

const AUDITED_FIELDS: VerifiableField[] = [
  'pos',
  'ipa',
  'meanings_vi',
  'definition_en',
  'collocations',
  'antonyms',
];

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

export function AuditWorkspace({
  isBusy,
  running,
  stageText,
  beginAbortableRun,
  onCancelRun,
  setRunning,
  setStageText,
}: {
  isBusy: boolean;
  running: boolean;
  stageText: string;
  beginAbortableRun: () => AbortSignal;
  onCancelRun: () => void;
  setRunning: (v: boolean) => void;
  setStageText: (s: string) => void;
}) {
  const items = useAppStore((s) => s.items);
  const getAIRuntimeConfig = useAppStore((s) => s.getAIRuntimeConfig);
  const saveBatchItems = useAppStore((s) => s.saveBatchItems);
  const setLastAIUsage = useAppStore((s) => s.setLastAIUsage);
  const refreshAIHistory = useAppStore((s) => s.refreshAIHistory);
  const openWordDetail = useUIStore((s) => s.openWordDetail);
  const pushToast = useUIStore((s) => s.pushToast);
  const { t, lang } = useI18n();

  const [applying, setApplying] = useState(false);
  const [auditResult, setAuditResult] = useState<{
    historyId: string;
    diffs: AIAuditDiffEntry[];
    usageText: string;
    model: string;
  } | null>(null);

  const health = useMemo(() => summarizeDatasetHealth(items), [items]);

  const unverifiedItems = useMemo(
    () => items.filter((i) => !i.deleted_at && deriveVerificationStatus(i) === 'unverified'),
    [items]
  );

  const localRepairable = useMemo(
    () =>
      items
        .map((it) => repairVocabularyItemLabels(it))
        .filter((x): x is VocabularyItem => x !== null),
    [items]
  );

  const handleAutoFixLocal = async () => {
    if (!localRepairable.length) return;
    setApplying(true);
    try {
      await saveBatchItems(localRepairable, null);
      pushToast(
        `${t.aiStudio.auditAutoFixDoneToast} ${localRepairable.length} ${t.common.words}.`,
        'success'
      );
    } finally {
      setApplying(false);
    }
  };

  const runBatchAudit = async (targets: VocabularyItem[]) => {
    if (!targets.length) return;
    const signal = beginAbortableRun();
    setRunning(true);
    setStageText(t.common.loading);
    try {
      const cfg = getAIRuntimeConfig();
      const res = await aiService.auditVocabularyBatch(targets, cfg, {
        signal,
        onStage: setStageText,
      });
      setLastAIUsage(res.usageText);
      setAuditResult(res);
      await refreshAIHistory();
    } catch (err) {
      await refreshAIHistory();
      if (!isAbortError(err)) {
        pushToast(getErrorMessage(err, t.common.errorTitle), 'error');
      }
    } finally {
      setRunning(false);
      setStageText('');
    }
  };

  const handleApplyDiffs = async () => {
    if (!auditResult) return;
    const selected = auditResult.diffs.filter((d) => d.selected);
    if (!selected.length) return;
    setApplying(true);
    try {
      const byId = new Map(items.map((i) => [i.id, i]));
      const updatedItems: VocabularyItem[] = [];

      for (const diff of selected) {
        const existing = byId.get(diff.id);
        if (!existing) continue;
        const nextTerm = diff.proposed.term.trim() || existing.term;

        updatedItems.push({
          ...existing,
          term: nextTerm,
          normalized_term: normalizeAnswer(nextTerm),
          item_type:
            diff.proposed.expression_type === 'structure'
              ? 'structure'
              : nextTerm.includes(' ')
                ? 'phrase'
                : 'word',
          expression_type: diff.proposed.expression_type,
          pos: diff.proposed.pos,
          ipa: diff.proposed.ipa,
          meanings_vi: diff.proposed.meanings_vi.length
            ? diff.proposed.meanings_vi
            : existing.meanings_vi,
          definition_en: diff.proposed.definition_en,
          accepted_answers: diff.proposed.accepted_answers,
          synonyms: diff.proposed.synonyms,
          antonyms: diff.proposed.antonyms,
          collocations: diff.proposed.collocations,
          usage_note: diff.proposed.usage_note || existing.usage_note || null,
          verification_status: 'ai_audited',
          verified_fields: AUDITED_FIELDS,
          confidence: null,
          ai_meta: {
            generated_by:
              existing.ai_meta?.generated_by || (existing.ai_generated ? 'ai' : 'manual'),
            provider: existing.ai_meta?.provider,
            model: auditResult.model,
            prompt_version: '2.3.0',
            generated_at: existing.ai_meta?.generated_at || existing.created_at,
            review_status: 'reviewed',
            verification_status: 'ai_audited',
            verified_fields: AUDITED_FIELDS,
            confidence: null,
            audit_notes: diff.issuesFixed,
          },
        });
      }

      if (updatedItems.length > 0) {
        await saveBatchItems(updatedItems, null);
        await aiService.markHistorySaved(auditResult.historyId, updatedItems.length);
        await refreshAIHistory();
        pushToast(`${t.aiStudio.auditAppliedToast}: ${updatedItems.length} ${t.common.words}`, 'success');
      }
      setAuditResult(null);
    } finally {
      setApplying(false);
    }
  };

  const toggleDiffSelected = (id: string) => {
    if (!auditResult) return;
    setAuditResult({
      ...auditResult,
      diffs: auditResult.diffs.map((d) => (d.id === id ? { ...d, selected: !d.selected } : d)),
    });
  };

  const selectedDiffCount = auditResult ? auditResult.diffs.filter((d) => d.selected).length : 0;
  const changedDiffCount = auditResult ? auditResult.diffs.filter((d) => d.changed).length : 0;

  return (
    <div className="space-y-4">
      {/* Top Dataset Health & Controls Card */}
      <div className="bg-surface border border-border rounded-card p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary" />
            <h2 className="text-base font-semibold">{t.aiStudio.auditTitle}</h2>
          </div>
          <p className="text-xs text-text-secondary leading-relaxed">{t.aiStudio.auditDesc}</p>
        </div>

        {/* 4 Summary KPI tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="p-3 rounded-[10px] bg-surface-secondary border border-border">
            <div className="text-[11px] text-text-secondary">{t.aiStudio.auditStatTotal}</div>
            <div className="text-lg font-bold font-mono text-text-primary mt-0.5">
              {health.totalItems}
            </div>
          </div>
          <div className="p-3 rounded-[10px] bg-surface-secondary border border-border">
            <div className="text-[11px] text-text-secondary">{t.aiStudio.auditStatContext}</div>
            <div className="text-lg font-bold font-mono text-primary mt-0.5">
              {health.withOriginalSentenceCount}/{health.totalItems}
            </div>
          </div>
          <div className="p-3 rounded-[10px] bg-surface-secondary border border-border">
            <div className="text-[11px] text-text-secondary">{t.aiStudio.auditStatSuspect}</div>
            <div
              className={`text-lg font-bold font-mono mt-0.5 ${
                health.flaggedItems.length > 0 ? 'text-warning' : 'text-success'
              }`}
            >
              {health.flaggedItems.length}
            </div>
          </div>
          <div className="p-3 rounded-[10px] bg-surface-secondary border border-border">
            <div className="text-[11px] text-text-secondary">{t.aiStudio.auditStatUnverified}</div>
            <div className="text-lg font-bold font-mono text-text-primary mt-0.5">
              {health.byVerificationStatus.unverified}
            </div>
          </div>
        </div>

        {/* 6 Expression Types & Verification Breakdown */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {EXPRESSION_TYPES.map((expr) => (
            <span
              key={expr}
              className="px-2.5 py-1 rounded-[8px] bg-surface-secondary border border-border text-text-secondary"
            >
              {t.vocabulary.expressionTypes[expr]}:{' '}
              <strong className="font-mono text-text-primary">
                {health.byExpressionType[expr]}
              </strong>
            </span>
          ))}
          <span className="px-2.5 py-1 rounded-[8px] bg-success-soft text-success font-medium">
            {t.vocabulary.verificationStatuses.human_verified}:{' '}
            <strong className="font-mono">{health.byVerificationStatus.human_verified}</strong>
          </span>
          <span className="px-2.5 py-1 rounded-[8px] bg-primary-soft text-primary font-medium">
            {t.vocabulary.verificationStatuses.ai_audited}:{' '}
            <strong className="font-mono">{health.byVerificationStatus.ai_audited}</strong>
          </span>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {localRepairable.length > 0 ? (
            <Button
              variant="primary"
              disabled={isBusy || applying}
              onClick={() => void handleAutoFixLocal()}
            >
              <CheckCircle2 className="w-4 h-4" />
              {`${t.aiStudio.auditAutoFixLocalBtn} (${localRepairable.length})`}
            </Button>
          ) : null}

          {health.flaggedItems.length > 0 ? (
            <Button
              variant="primary"
              disabled={isBusy}
              onClick={() =>
                void runBatchAudit(health.flaggedItems.slice(0, 24).map((f) => f.item))
              }
            >
              <Sparkles className="w-4 h-4" />
              {running
                ? stageText || t.common.loading
                : `${t.aiStudio.auditRunFlagged} (${Math.min(24, health.flaggedItems.length)})`}
            </Button>
          ) : null}

          <Button
            variant={health.flaggedItems.length === 0 ? 'primary' : 'secondary'}
            disabled={isBusy || unverifiedItems.length === 0}
            onClick={() => void runBatchAudit(unverifiedItems.slice(0, 20))}
          >
            <ShieldCheck className="w-4 h-4" />
            {running && health.flaggedItems.length === 0
              ? stageText || t.common.loading
              : t.aiStudio.auditRunUnverified}
          </Button>

          {isBusy ? (
            <Button variant="secondary" onClick={onCancelRun}>
              <X className="w-3.5 h-3.5" />
              {t.aiStudio.cancelRun}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Before -> After Audit Diff Preview */}
      {auditResult ? (
        <div className="bg-surface border border-border rounded-card overflow-hidden animate-fade-in">
          <div className="p-4 border-b border-border bg-surface-secondary/50 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-semibold">
                  {t.aiStudio.auditDiffTitle} ({selectedDiffCount}/{auditResult.diffs.length})
                </h3>
                {changedDiffCount > 0 ? (
                  <Badge tone="warning">
                    {changedDiffCount} {t.aiStudio.auditChangedBadge}
                  </Badge>
                ) : null}
                {auditResult.usageText ? <Badge tone="primary">{auditResult.usageText}</Badge> : null}
              </div>
              <p className="text-xs text-text-secondary">{t.aiStudio.auditDiffDesc}</p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {changedDiffCount > 0 && changedDiffCount < auditResult.diffs.length ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setAuditResult({
                      ...auditResult,
                      diffs: auditResult.diffs.map((d) => ({ ...d, selected: d.changed })),
                    })
                  }
                >
                  {t.aiStudio.auditSelectChangedOnly}
                </Button>
              ) : null}
              <Button size="sm" variant="secondary" onClick={() => setAuditResult(null)}>
                {t.aiStudio.previewDiscard}
              </Button>
            </div>
          </div>

          <div className="divide-y divide-border max-h-[62vh] overflow-y-auto">
            {auditResult.diffs.map((d) => {
              const termChanged = d.original.term !== d.proposed.term;
              const exprChanged =
                d.original.expression_type !== d.proposed.expression_type ||
                d.original.pos.toLowerCase() !== d.proposed.pos.toLowerCase();
              const meaningChanged =
                d.original.meanings_vi.join(', ') !== d.proposed.meanings_vi.join(', ');
              const defChanged = d.original.definition_en !== d.proposed.definition_en;
              const collocChanged =
                d.original.collocations.join(', ') !== d.proposed.collocations.join(', ');
              const antChanged =
                d.original.antonyms.join(', ') !== d.proposed.antonyms.join(', ');

              return (
                <div key={d.id} className="p-4 flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={d.selected}
                    onChange={() => toggleDiffSelected(d.id)}
                    aria-label={d.proposed.term}
                    className="mt-1 rounded accent-primary"
                  />
                  <div className="flex-1 min-w-0 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      {termChanged ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-sm">
                          <span className="line-through text-danger/80">{d.original.term}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-text-secondary" />
                          <span className="text-success">{d.proposed.term}</span>
                        </span>
                      ) : (
                        <span className="font-semibold text-sm text-text-primary">
                          {d.proposed.term}
                        </span>
                      )}
                      {d.proposed.ipa ? (
                        <span className="font-mono text-text-secondary">{d.proposed.ipa}</span>
                      ) : null}
                      <Badge tone={d.changed ? 'warning' : 'success'}>
                        {d.changed ? t.aiStudio.auditChangedBadge : t.aiStudio.auditNoChangeBadge}
                      </Badge>
                    </div>

                    {exprChanged ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded bg-danger-soft text-danger line-through">
                          {d.original.pos || '—'} ·{' '}
                          {t.vocabulary.expressionTypes[d.original.expression_type]}
                        </span>
                        <ArrowRight className="w-3 h-3 text-text-secondary" />
                        <span className="px-2 py-0.5 rounded bg-success-soft text-success font-medium">
                          {d.proposed.pos} ·{' '}
                          {t.vocabulary.expressionTypes[d.proposed.expression_type]}
                        </span>
                      </div>
                    ) : null}

                    {meaningChanged ? (
                      <div className="space-y-0.5">
                        <div className="line-through text-text-secondary">
                          {d.original.meanings_vi.join(', ')}
                        </div>
                        <div className="font-medium text-success">
                          → {d.proposed.meanings_vi.join(', ')}
                        </div>
                      </div>
                    ) : (
                      <div className="text-text-primary font-medium">
                        {d.proposed.meanings_vi.join(', ')}
                      </div>
                    )}

                    {defChanged ? (
                      <div className="space-y-0.5">
                        <div className="line-through text-text-secondary">
                          {d.original.definition_en}
                        </div>
                        <div className="text-text-primary">→ {d.proposed.definition_en}</div>
                      </div>
                    ) : null}

                    {collocChanged ? (
                      <div className="space-y-0.5">
                        <div className="text-text-secondary">
                          Collocations:{' '}
                          <span className="line-through text-danger/80">
                            {d.original.collocations.join(', ') || '[]'}
                          </span>{' '}
                          →{' '}
                          <span className="text-text-primary font-medium">
                            {d.proposed.collocations.join(', ') || '[]'}
                          </span>
                        </div>
                      </div>
                    ) : null}

                    {antChanged ? (
                      <div className="text-text-secondary">
                        {t.vocabulary.detailAntonyms}:{' '}
                        <span className="line-through text-danger/80">
                          {d.original.antonyms.join(', ') || '[]'}
                        </span>{' '}
                        →{' '}
                        <span className="text-text-primary font-medium">
                          {d.proposed.antonyms.join(', ') || '[]'}
                        </span>
                      </div>
                    ) : null}

                    {d.proposed.usage_note ? (
                      <div className="px-2.5 py-1.5 rounded bg-surface-secondary border border-border text-text-primary">
                        <span className="font-semibold text-text-secondary mr-1">
                          {t.vocabulary.detailUsageNote}:
                        </span>
                        {d.proposed.usage_note}
                      </div>
                    ) : null}

                    {d.issuesFixed.length > 0 ? (
                      <div className="text-[11px] text-primary space-y-0.5">
                        {d.issuesFixed.map((note, idx) => (
                          <div key={idx}>• {note}</div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="p-4 border-t border-border bg-surface-secondary/40 flex justify-end">
            <Button
              variant="primary"
              disabled={applying || selectedDiffCount === 0}
              onClick={() => void handleApplyDiffs()}
            >
              <Save className="w-4 h-4" />
              {applying ? t.common.saving : `${t.aiStudio.auditApplyBtn} (${selectedDiffCount})`}
            </Button>
          </div>
        </div>
      ) : health.flaggedItems.length > 0 ? (
        <div className="bg-surface border border-border rounded-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-surface-secondary/50 text-xs font-semibold text-text-primary">
            {t.aiStudio.auditStatSuspect} ({health.flaggedItems.length})
          </div>
          <div className="divide-y divide-border max-h-[52vh] overflow-y-auto">
            {health.flaggedItems.slice(0, 50).map(({ item, issues }) => (
              <div
                key={item.id}
                onClick={() => openWordDetail(item.id)}
                className="p-3.5 hover:bg-surface-secondary/50 cursor-pointer transition-ui space-y-1.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm text-text-primary">{item.term}</span>
                  {item.pos ? <Badge tone="neutral">{item.pos}</Badge> : null}
                  <span className="text-xs text-text-secondary truncate">
                    {item.meanings_vi.join(', ')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {issues.map((iss, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-warning-soft text-warning text-[11px]"
                    >
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      {lang === 'en' ? iss.messageEn : iss.messageVi}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="bg-surface border border-border rounded-card p-6 flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-text-primary">{t.aiStudio.auditCleanTitle}</h3>
            <p className="text-xs text-text-secondary leading-relaxed">{t.aiStudio.auditCleanDesc}</p>
          </div>
        </div>
      )}
    </div>
  );
}
