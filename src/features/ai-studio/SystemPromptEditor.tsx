import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, RotateCcw, Save, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Textarea } from '@/components/ui/Input';
import {
  getDefaultSystemPrompt,
  type EditablePromptTask,
} from '@/infrastructure/ai/prompts';
import { useAppStore } from '@/stores/app.store';
import { useUIStore } from '@/stores/ui.store';
import { useI18n } from '@/core/i18n/useI18n';

export function SystemPromptEditor({
  task,
  defaultExpanded = false,
  compact = true,
}: {
  task: EditablePromptTask;
  defaultExpanded?: boolean;
  compact?: boolean;
}) {
  const customPrompts = useAppStore((s) => s.customSystemPrompts);
  const setCustomSystemPrompt = useAppStore((s) => s.setCustomSystemPrompt);
  const resetCustomSystemPrompt = useAppStore((s) => s.resetCustomSystemPrompt);
  const pushToast = useUIStore((s) => s.pushToast);
  const { t } = useI18n();

  const taskLabels: Record<EditablePromptTask, string> = {
    quick_enrichment: t.aiStudio.tabs.enrich,
    word_list_generation: t.aiStudio.tabs.words,
    passage_extraction: t.aiStudio.tabs.passage,
    transcript_extraction: t.aiStudio.tabs.transcript,
    explain_word: t.vocabulary.detailExplainBtn,
    explain_mistake: t.practice.explainMistake,
  };

  const defaultText = getDefaultSystemPrompt(task);
  const savedCustom = customPrompts[task];
  const isCustomized = Boolean(savedCustom && savedCustom.trim().length > 0);
  const activeText = isCustomized ? savedCustom! : defaultText;

  const [expanded, setExpanded] = useState(defaultExpanded);
  const [draft, setDraft] = useState(activeText);

  useEffect(() => {
    setDraft(activeText);
  }, [activeText, task]);

  const dirty = draft.trim() !== activeText.trim();
  const isJsonTask =
    task === 'quick_enrichment' ||
    task === 'word_list_generation' ||
    task === 'passage_extraction' ||
    task === 'transcript_extraction';

  const handleSave = () => {
    const trimmed = draft.trim();
    if (!trimmed || trimmed === defaultText.trim()) {
      resetCustomSystemPrompt(task);
      pushToast(t.aiStudio.promptDefault, 'info');
      return;
    }
    setCustomSystemPrompt(task, trimmed);
    pushToast(t.aiStudio.promptSaveDefault, 'success');
  };

  const handleReset = () => {
    resetCustomSystemPrompt(task);
    setDraft(defaultText);
    pushToast(t.aiStudio.promptReset, 'info');
  };

  return (
    <div className={`rounded-[10px] border border-border ${compact ? 'bg-surface-secondary/40' : 'bg-surface'}`}>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-surface-secondary/70 rounded-[10px] transition-ui"
      >
        <div className="flex items-center gap-2 min-w-0">
          <SlidersHorizontal className="w-3.5 h-3.5 text-text-secondary shrink-0" />
          <span className="text-xs font-medium text-text-primary truncate">
            {t.aiStudio.promptLabel} · {taskLabels[task]}
          </span>
          <Badge tone={isCustomized ? 'primary' : 'neutral'}>
            {isCustomized ? t.aiStudio.promptCustom : t.aiStudio.promptDefault}
          </Badge>
          {dirty ? <Badge tone="warning">{t.aiStudio.promptUnsaved}</Badge> : null}
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-text-secondary shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-text-secondary shrink-0" />
        )}
      </button>

      {expanded ? (
        <div className="px-3.5 pb-3.5 pt-2 space-y-2.5 border-t border-border">
          {isJsonTask ? (
            <p className="text-[11px] text-warning leading-relaxed">{t.aiStudio.promptJsonNote}</p>
          ) : null}
          <Textarea
            rows={compact ? 6 : 8}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="font-mono text-xs leading-relaxed"
            aria-label={`${t.aiStudio.promptLabel} - ${taskLabels[task]}`}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-text-secondary font-mono">
              {draft.length} {t.aiStudio.charsLabel}
            </span>
            <div className="flex items-center gap-2">
              {isCustomized || dirty ? (
                <Button size="sm" variant="ghost" onClick={handleReset}>
                  <RotateCcw className="w-3.5 h-3.5" />
                  {t.aiStudio.promptReset}
                </Button>
              ) : null}
              <Button size="sm" variant="primary" disabled={!dirty} onClick={handleSave}>
                <Save className="w-3.5 h-3.5" />
                {t.aiStudio.promptSaveDefault}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
