import { useState } from 'react';
import { ChevronDown, ChevronUp, RotateCcw, SlidersHorizontal } from 'lucide-react';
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

  const handleChange = (nextValue: string) => {
    if (!nextValue.trim() || nextValue.trim() === defaultText.trim()) {
      resetCustomSystemPrompt(task);
      return;
    }
    setCustomSystemPrompt(task, nextValue);
  };

  const handleReset = () => {
    resetCustomSystemPrompt(task);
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
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-text-secondary shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-text-secondary shrink-0" />
        )}
      </button>

      {expanded ? (
        <div className="px-3.5 pb-3.5 pt-2.5 space-y-2.5 border-t border-border">
          <p className="text-[11px] text-text-secondary leading-relaxed">
            {t.aiStudio.promptAutoSavedNote}
          </p>
          <Textarea
            rows={compact ? 4 : 5}
            value={activeText}
            onChange={(e) => handleChange(e.target.value)}
            className="font-mono text-xs leading-relaxed"
            aria-label={`${t.aiStudio.promptLabel} - ${taskLabels[task]}`}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-text-secondary font-mono">
              {activeText.length} {t.aiStudio.charsLabel}
            </span>
            {isCustomized ? (
              <Button size="sm" variant="ghost" onClick={handleReset}>
                <RotateCcw className="w-3.5 h-3.5" />
                {t.aiStudio.promptReset}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
