import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Sparkles,
  Upload,
  History,
  AlertTriangle,
  Settings2,
  FileText,
  Link2,
  X,
  ChevronDown,
  ChevronUp,
  BookOpen,
} from 'lucide-react';
import { PageContainer } from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Textarea } from '@/components/ui/Input';
import { EmptyState } from '@/components/common/States';
import { useAppStore } from '@/stores/app.store';
import { useUIStore } from '@/stores/ui.store';
import { aiService } from '@/infrastructure/ai/AIService';
import type { ExtractionDepth } from '@/infrastructure/ai/prompts';
import type { AICandidateItem } from '@/core/domain/ai';
import { createManualVocabularyItem } from '@/core/services/VocabularyService';
import { parseTranscriptText } from '@/core/utils/transcript';
import { parseWordListInput } from '@/core/utils/wordList';
import { APP_CONFIG } from '@/app/app-config';
import { extractYouTubeVideoId, toCanonicalYouTubeUrl } from '@/core/utils/youtube';
import { fetchYouTubeTranscript } from '@/infrastructure/ai/youtubeTranscript';
import { formatDateTime } from '@/core/utils/date';
import { getErrorMessage } from '@/core/utils/errors';
import { GenerationPreview } from './GenerationPreview';
import { SystemPromptEditor } from './SystemPromptEditor';
import { AuditWorkspace } from './AuditWorkspace';
import { useI18n } from '@/core/i18n/useI18n';

type StudioTab = 'words' | 'extract' | 'audit' | 'history';
type ExtractSourceMode = 'passage' | 'transcript';

const SAMPLE_IELTS_PASSAGE = {
  title: 'IELTS Reading — Urban Microclimates & Resilient Architecture',
  text: [
    'Over the past half-century, unchecked urban sprawl has fundamentally altered local microclimates across major metropolitan areas. As expanses of vegetation are systematically replaced by heat-absorbing asphalt and concrete, cities experience a pronounced urban heat-island effect that can elevate ambient temperatures by several degrees compared with surrounding rural hinterlands. Far from being a mere inconvenience, these thermal anomalies exacerbate air pollution, strain municipal power grids during peak demand, and pose a grave threat to vulnerable populations. Empirical studies consistently demonstrate that low-income neighbourhoods bear the brunt of extreme heatwaves, largely because historical zoning policies left them devoid of tree canopies and accessible green spaces, thereby entrenching socioeconomic disparities.',
    'In response to mounting climate pressures, urban planners and architects recognize an urgent imperative to rethink conventional building paradigms rather than merely maintaining the status quo. Retrofitting ageing commercial districts with vegetated rooftops, vertical gardens, and permeable pavements has emerged as a pragmatic strategy to mitigate stormwater runoff while simultaneously cooling street-level corridors. When integrated thoughtfully, green infrastructure does far more than regulate temperature: it fosters urban biodiversity by restoring fragmented habitats for pollinators and indigenous flora. This holistic approach stands in stark contrast to short-sighted reliance on energy-intensive air conditioning, which ironically vents waste heat outdoors and compounds the very problem it seeks to alleviate.',
    'Furthermore, a growing body of compelling evidence links daily exposure to naturalistic urban environments with measurable cognitive and psychological benefits. Residents living in close proximity to biodiverse parks exhibit lower cortisol levels, reduced mental fatigue, and stronger social cohesion, all of which bolster long-term public health outcomes and curb healthcare expenditure. Nevertheless, widespread adoption still faces formidable obstacles, most notably prohibitive upfront capital costs and fragmented regulatory jurisdictions that hamper coordinated municipal action. Overcoming these hurdles requires a concerted effort from policymakers to introduce targeted fiscal incentives, streamline building codes, and strike a delicate balance between high-density housing targets and ecological resilience.',
  ].join('\n\n'),
};

function resolveInitialRoute(params: URLSearchParams): {
  tab: StudioTab;
  extractMode: ExtractSourceMode;
} {
  const raw = params.get('tab');
  if (raw === 'history') return { tab: 'history', extractMode: 'passage' };
  if (raw === 'audit') return { tab: 'audit', extractMode: 'passage' };
  if (raw === 'passage') return { tab: 'extract', extractMode: 'passage' };
  if (raw === 'transcript') return { tab: 'extract', extractMode: 'transcript' };
  if (raw === 'extract') return { tab: 'extract', extractMode: 'passage' };
  return { tab: 'words', extractMode: 'passage' };
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

export function AIStudioPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initial = resolveInitialRoute(searchParams);

  const [tab, setTab] = useState<StudioTab>(initial.tab);
  const [extractMode, setExtractMode] = useState<ExtractSourceMode>(initial.extractMode);
  const [extractionDepth, setExtractionDepth] = useState<ExtractionDepth>('deep');

  const items = useAppStore((s) => s.items);
  const aiProvider = useAppStore((s) => s.aiProvider);
  const geminiModel = useAppStore((s) => s.geminiModel);
  const deepInfraModel = useAppStore((s) => s.deepInfraModel);
  const sessionGeminiKey = useAppStore((s) => s.sessionGeminiKey);
  const sessionDeepInfraKey = useAppStore((s) => s.sessionDeepInfraKey);
  const aiHistory = useAppStore((s) => s.aiHistory);
  const getAIRuntimeConfig = useAppStore((s) => s.getAIRuntimeConfig);
  const saveBatchItems = useAppStore((s) => s.saveBatchItems);
  const setLastAIUsage = useAppStore((s) => s.setLastAIUsage);
  const refreshAIHistory = useAppStore((s) => s.refreshAIHistory);
  const pushToast = useUIStore((s) => s.pushToast);
  const { t } = useI18n();

  // Inputs
  const [wordListInput, setWordListInput] = useState(searchParams.get('term') || '');
  const [wordListContext, setWordListContext] = useState('');
  const [passageInput, setPassageInput] = useState('');
  const [passageTitle, setPassageTitle] = useState('');
  const [transcriptInput, setTranscriptInput] = useState('');
  const [transcriptTitle, setTranscriptTitle] = useState('');
  const [transcriptUrl, setTranscriptUrl] = useState('');
  const [transcriptMeta, setTranscriptMeta] = useState<string | null>(null);
  const [showSourceMeta, setShowSourceMeta] = useState(false);
  const [youtubeInput, setYoutubeInput] = useState('');
  const [fetchingYoutube, setFetchingYoutube] = useState(false);
  const [youtubeNotice, setYoutubeNotice] = useState<{
    title: string;
    canonicalUrl: string;
    videoId: string;
  } | null>(null);

  // Runtime & preview state
  const [running, setRunning] = useState(false);
  const [stageText, setStageText] = useState('');
  const [saving, setSaving] = useState(false);
  const [inputCollapsed, setInputCollapsed] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const [previewState, setPreviewState] = useState<{
    historyId: string;
    candidates: AICandidateItem[];
    usageText: string;
    droppedCount: number;
    defaultSetTitle: string;
    sourceType: 'passage' | 'transcript' | 'manual';
    sourceTitle: string;
    sourceUrl?: string;
    contextHint?: string;
  } | null>(null);

  useEffect(() => {
    const paramTerm = searchParams.get('term');
    if (paramTerm) {
      setWordListInput(paramTerm);
      setTab('words');
      return;
    }
    const route = resolveInitialRoute(searchParams);
    if (searchParams.get('tab')) {
      setTab(route.tab);
      if (searchParams.get('tab') === 'passage' || searchParams.get('tab') === 'transcript') {
        setExtractMode(route.extractMode);
      }
    }
  }, [searchParams]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const needsSessionKey =
    (aiProvider === 'private_gemini' && !sessionGeminiKey) ||
    (aiProvider === 'private_deepinfra' && !sessionDeepInfraKey);

  const activeProviderLabel =
    aiProvider === 'pool_gemini'
      ? `Pool Gemini · ${geminiModel}`
      : aiProvider === 'private_gemini'
        ? `Gemini BYOK · ${geminiModel}`
        : `DeepInfra BYOK · ${deepInfraModel}`;

  const beginAbortableRun = (): AbortSignal => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    return ctrl.signal;
  };

  const handleCancelRun = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
    setFetchingYoutube(false);
    setStageText('');
    pushToast(t.aiStudio.cancelledToast, 'info');
  };

  const changeTab = (next: StudioTab) => {
    setTab(next);
    setPreviewState(null);
    setInputCollapsed(false);
    setSearchParams({ tab: next });
  };

  const openPreview = (next: NonNullable<typeof previewState>) => {
    setPreviewState(next);
    setInputCollapsed(true);
  };

  const handleRun = async () => {
    const signal = beginAbortableRun();
    setRunning(true);
    setStageText(t.common.loading);
    try {
      const cfg = getAIRuntimeConfig();
      if (tab === 'words') {
        const res = await aiService.generateFromWordList(wordListInput, cfg, items, {
          contextHint: wordListContext,
          signal,
          onStage: setStageText,
        });
        setLastAIUsage(res.usageText);
        openPreview({
          historyId: res.historyId,
          candidates: res.candidates,
          usageText: res.usageText,
          droppedCount: res.droppedCount,
          defaultSetTitle: 'Word List',
          sourceType: 'manual',
          sourceTitle: wordListContext.trim() || 'AI Studio',
          contextHint: wordListContext.trim() || undefined,
        });
      } else if (tab === 'extract' && extractMode === 'passage') {
        const title = passageTitle.trim() || 'Reading Passage';
        const res = await aiService.extractFromPassage(
          passageInput,
          title,
          cfg,
          items,
          setStageText,
          signal,
          extractionDepth
        );
        setLastAIUsage(res.usageText);
        openPreview({
          historyId: res.historyId,
          candidates: res.candidates,
          usageText: res.usageText,
          droppedCount: res.droppedCount,
          defaultSetTitle: title,
          sourceType: 'passage',
          sourceTitle: title,
          contextHint: passageTitle.trim() || undefined,
        });
      } else if (tab === 'extract' && extractMode === 'transcript') {
        const title = transcriptTitle.trim() || 'Video Transcript';
        const res = await aiService.extractFromTranscript(
          transcriptInput,
          title,
          cfg,
          items,
          setStageText,
          signal,
          extractionDepth
        );
        setLastAIUsage(res.usageText);
        openPreview({
          historyId: res.historyId,
          candidates: res.candidates,
          usageText: res.usageText,
          droppedCount: res.droppedCount,
          defaultSetTitle: title,
          sourceType: 'transcript',
          sourceTitle: title,
          sourceUrl: transcriptUrl.trim() || undefined,
          contextHint: title,
        });
      }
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

  const handleRegenerateOne = async (cand: AICandidateItem) => {
    try {
      const replacement = await aiService.regenerateCandidate(
        cand.term,
        cand.original_sentence || previewState?.contextHint,
        getAIRuntimeConfig(),
        items
      );
      if (!replacement || !previewState) return;
      setPreviewState({
        ...previewState,
        candidates: previewState.candidates.map((c) =>
          c.tempId === cand.tempId
            ? { ...replacement, tempId: cand.tempId, selected: c.selected }
            : c
        ),
      });
      pushToast(`"${cand.term}" ✓`, 'success');
    } catch (err) {
      pushToast(getErrorMessage(err, t.common.errorTitle), 'error');
    }
  };

  const handleSaveSelected = async (opts: { targetSetId: string | null; newSetTitle: string }) => {
    if (!previewState) return;
    const selected = previewState.candidates.filter((c) => c.selected);
    if (!selected.length) return;
    setSaving(true);
    try {
      const existingById = new Map(items.map((i) => [i.id, i]));
      const modelUsed = aiProvider === 'private_deepinfra' ? deepInfraModel : geminiModel;

      const vocabItems = selected.map((c) => {
        const fresh = createManualVocabularyItem({
          term: c.term,
          meaningsVi: c.meanings_vi,
          pos: c.pos,
          expressionType: c.expression_type,
          ipa: c.ipa,
          definitionEn: c.definition_en,
          senseLabel: c.sense_label,
          usageNote: c.usage_note,
          acceptedAnswers: c.accepted_answers,
          collocations: c.collocations,
          synonyms: c.synonyms,
          antonyms: c.antonyms,
          examples: c.examples,
          tags: c.tags,
          difficulty: c.difficulty,
          originalSentence: c.original_sentence || undefined,
          sourceTitle: previewState.sourceTitle,
          sourceUrl: previewState.sourceUrl,
          sourceType: previewState.sourceType,
          aiGenerated: true,
          verificationStatus: 'unverified',
          verifiedFields: [],
          aiMeta: {
            generated_by: 'ai',
            provider: aiProvider,
            model: modelUsed,
            prompt_version: '2.3.0',
            generated_at: new Date().toISOString(),
            review_status: 'unreviewed',
            verification_status: 'unverified',
            verified_fields: [],
            confidence: null,
          },
          forceNewId: false,
        });

        // Update existing word in-place instead of creating duplicates
        const existing = c.duplicateItemId ? existingById.get(c.duplicateItemId) : undefined;
        if (existing) {
          return {
            ...fresh,
            id: existing.id,
            original_sentence: fresh.original_sentence || existing.original_sentence || null,
            source_title: fresh.source_title || existing.source_title || null,
            source_url: fresh.source_url || existing.source_url || null,
            source_type:
              fresh.source_type && fresh.source_type !== 'manual'
                ? fresh.source_type
                : existing.source_type || fresh.source_type,
            ai_explanation: existing.ai_explanation ?? null,
            created_at: existing.created_at,
          };
        }
        return fresh;
      });

      await saveBatchItems(vocabItems, opts.targetSetId, opts.newSetTitle || undefined);
      await aiService.markHistorySaved(previewState.historyId, vocabItems.length);
      await refreshAIHistory();
      pushToast(`+${vocabItems.length} ${t.common.words}`, 'success');
      setPreviewState(null);
      setInputCollapsed(false);
      navigate('/vocabulary');
    } finally {
      setSaving(false);
    }
  };

  const handleTranscriptFile = async (file: File | undefined) => {
    if (!file) return;
    const raw = await file.text();
    const parsed = parseTranscriptText(raw, file.name);
    setTranscriptInput(parsed.text);
    setTranscriptTitle(file.name.replace(/\.(txt|srt|vtt)$/i, ''));
    setTranscriptMeta(`${parsed.format.toUpperCase()} · ${parsed.lineCount}`);
  };

  const handleYouTubeImport = async (autoExtract: boolean, opts?: { skipCaptions?: boolean }) => {
    const videoId = extractYouTubeVideoId(youtubeInput);
    if (!videoId) {
      pushToast(t.aiStudio.youtubeInvalidUrl, 'error');
      return;
    }

    const signal = beginAbortableRun();
    const canonicalUrl = toCanonicalYouTubeUrl(videoId);
    setYoutubeNotice(null);
    setFetchingYoutube(true);
    setRunning(autoExtract);
    setStageText(opts?.skipCaptions ? t.aiStudio.youtubeAnalyzingVideo : t.aiStudio.youtubeFetching);
    setTranscriptUrl(canonicalUrl);

    try {
      const cfg = getAIRuntimeConfig();
      const user = useAppStore.getState().user;
      const shouldGoDirectToGemini =
        autoExtract &&
        (opts?.skipCaptions || (!user && cfg.provider === 'private_gemini')) &&
        cfg.provider !== 'private_deepinfra';

      if (shouldGoDirectToGemini) {
        setStageText(t.aiStudio.youtubeAnalyzingVideo);
        const videoTitle = transcriptTitle.trim() || `YouTube (${videoId})`;
        const fallbackRes = await aiService.extractFromYouTubeVideo(
          canonicalUrl,
          videoTitle,
          cfg,
          items,
          setStageText,
          signal,
          extractionDepth
        );
        setLastAIUsage(fallbackRes.usageText);
        openPreview({
          historyId: fallbackRes.historyId,
          candidates: fallbackRes.candidates,
          usageText: fallbackRes.usageText,
          droppedCount: fallbackRes.droppedCount,
          defaultSetTitle: videoTitle,
          sourceType: 'transcript',
          sourceTitle: videoTitle,
          sourceUrl: canonicalUrl,
          contextHint: videoTitle,
        });
        await refreshAIHistory();
        return;
      }

      const fetched = await fetchYouTubeTranscript(canonicalUrl);
      if (signal.aborted) return;

      if (fetched.ok) {
        setTranscriptTitle(fetched.title);
        setTranscriptUrl(fetched.canonicalUrl);
        setTranscriptInput(fetched.text);
        const kindLabel = fetched.isAuto
          ? t.aiStudio.youtubeAutoLabel
          : t.aiStudio.youtubeManualLabel;
        const truncNote = fetched.truncated ? ` · ${t.aiStudio.youtubeTruncatedNote}` : '';
        setTranscriptMeta(
          `${fetched.language.toUpperCase()} (${kindLabel}) · ${fetched.lineCount}${truncNote}`
        );

        if (!autoExtract) {
          pushToast(t.aiStudio.youtubeLoadedToast, 'success');
          return;
        }

        const res = await aiService.extractFromTranscript(
          fetched.text,
          fetched.title,
          cfg,
          items,
          setStageText,
          signal,
          extractionDepth
        );
        setLastAIUsage(res.usageText);
        openPreview({
          historyId: res.historyId,
          candidates: res.candidates,
          usageText: res.usageText,
          droppedCount: res.droppedCount,
          defaultSetTitle: fetched.title || 'YouTube Transcript',
          sourceType: 'transcript',
          sourceTitle: fetched.title || 'YouTube Transcript',
          sourceUrl: fetched.canonicalUrl,
          contextHint: fetched.title,
        });
        await refreshAIHistory();
        return;
      }

      if (fetched.code === 'AUTH_REQUIRED') {
        pushToast(t.aiStudio.youtubeAuthRequired, 'error');
        return;
      }

      if (fetched.title) setTranscriptTitle(fetched.title);

      const isCaptionUnavailable =
        fetched.code === 'NO_CAPTIONS' ||
        fetched.code === 'BLOCKED' ||
        fetched.code === 'EMPTY_CAPTIONS' ||
        fetched.code === 'NETWORK_ERROR' ||
        fetched.code === 'SERVER_ERROR';

      const canFallbackToGemini =
        autoExtract &&
        isCaptionUnavailable &&
        (cfg.provider === 'pool_gemini' || cfg.provider === 'private_gemini');

      if (canFallbackToGemini) {
        setStageText(t.aiStudio.youtubeAnalyzingVideo);
        const titleForVideo = fetched.title || `YouTube (${videoId})`;
        const res = await aiService.extractFromYouTubeVideo(
          canonicalUrl,
          titleForVideo,
          cfg,
          items,
          setStageText,
          signal,
          extractionDepth
        );
        setLastAIUsage(res.usageText);
        openPreview({
          historyId: res.historyId,
          candidates: res.candidates,
          usageText: res.usageText,
          droppedCount: res.droppedCount,
          defaultSetTitle: titleForVideo,
          sourceType: 'transcript',
          sourceTitle: titleForVideo,
          sourceUrl: canonicalUrl,
          contextHint: titleForVideo,
        });
        await refreshAIHistory();
        return;
      }

      if (isCaptionUnavailable) {
        setYoutubeNotice({
          title: fetched.title || `YouTube (${videoId})`,
          canonicalUrl,
          videoId,
        });
        if (autoExtract && cfg.provider === 'private_deepinfra') {
          pushToast(t.aiStudio.youtubeDeepInfraNoVideo, 'error');
        }
        return;
      }

      pushToast(fetched.error, 'error');
    } catch (err) {
      await refreshAIHistory();
      if (!isAbortError(err)) {
        pushToast(getErrorMessage(err, t.common.errorTitle), 'error');
      }
    } finally {
      setFetchingYoutube(false);
      setRunning(false);
      setStageText('');
    }
  };

  const handleYouTubeTranscribe = async () => {
    if (!youtubeNotice) return;
    const signal = beginAbortableRun();
    setFetchingYoutube(true);
    setStageText(t.aiStudio.youtubeTranscribing);
    try {
      const cfg = getAIRuntimeConfig();
      const res = await aiService.transcribeYouTubeVideo(
        youtubeNotice.canonicalUrl,
        cfg,
        setStageText,
        signal
      );
      setLastAIUsage(res.usageText);
      setTranscriptTitle(youtubeNotice.title);
      setTranscriptUrl(youtubeNotice.canonicalUrl);
      setTranscriptInput(res.text);
      setTranscriptMeta(
        `Gemini · ${res.model} · ${res.text.length.toLocaleString()} ${t.aiStudio.charsLabel}`
      );
      setYoutubeNotice(null);
      pushToast(t.aiStudio.youtubeTranscribedToast, 'success');
    } catch (err) {
      if (!isAbortError(err)) {
        pushToast(getErrorMessage(err, t.common.errorTitle), 'error');
      }
    } finally {
      setFetchingYoutube(false);
      setStageText('');
    }
  };

  const tabs: { id: StudioTab; label: string }[] = [
    { id: 'words', label: t.aiStudio.tabs.words },
    { id: 'extract', label: t.aiStudio.tabs.extract },
    { id: 'audit', label: t.aiStudio.tabs.audit },
    { id: 'history', label: `${t.aiStudio.tabs.history} (${aiHistory.length})` },
  ];

  const parsedWordList = useMemo(() => parseWordListInput(wordListInput), [wordListInput]);
  const wordBatchCount = Math.ceil(
    parsedWordList.entries.length / APP_CONFIG.aiLimits.wordListBatchSize
  );

  const isBusy = running || fetchingYoutube;

  return (
    <PageContainer className="space-y-5">
      {/* Header row with provider chip */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border pb-px">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 sm:mx-0 sm:px-0">
          {tabs.map((item) => (
            <button
              key={item.id}
              onClick={() => changeTab(item.id)}
              className={`px-3.5 py-2.5 text-sm font-medium border-b-2 transition-ui whitespace-nowrap ${
                tab === item.id
                  ? 'border-primary text-primary'
                  : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <button
          onClick={() => navigate('/settings?tab=ai')}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 mb-1.5 rounded-[8px] bg-surface-secondary border border-border text-xs font-mono text-text-secondary hover:text-text-primary transition-ui"
        >
          <Settings2 className="w-3.5 h-3.5" />
          <span>{activeProviderLabel}</span>
        </button>
      </div>

      {needsSessionKey && tab !== 'history' ? (
        <div className="p-3.5 rounded-card bg-warning-soft border border-warning/30 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-2 text-warning font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {t.aiStudio.missingKeyBanner}
          </span>
          <Button size="sm" variant="outline" onClick={() => navigate('/settings?tab=ai')}>
            {t.aiStudio.configAI}
          </Button>
        </div>
      ) : null}

      {/* Collapsed input bar while reviewing Preview */}
      {previewState && inputCollapsed && tab !== 'history' ? (
        <div className="max-w-3xl bg-surface border border-border rounded-card px-4 py-3 flex items-center justify-between gap-3 text-xs">
          <div className="min-w-0 truncate text-text-secondary">
            <span className="font-semibold text-text-primary">{t.aiStudio.collapsedInputLabel}:</span>{' '}
            {previewState.sourceTitle}
          </div>
          <Button size="sm" variant="ghost" onClick={() => setInputCollapsed(false)}>
            <ChevronDown className="w-3.5 h-3.5" />
            {t.aiStudio.editInputBtn}
          </Button>
        </div>
      ) : null}

      {/* ==================== 1. WORD LIST WORKSPACE ==================== */}
      {tab === 'words' && (!previewState || !inputCollapsed) ? (
        <div className="max-w-2xl bg-surface border border-border rounded-card p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1">
              <h2 className="text-base font-semibold">{t.aiStudio.wordsTitle}</h2>
              <p className="text-xs text-text-secondary">{t.aiStudio.wordsDesc}</p>
            </div>
            {previewState ? (
              <Button size="sm" variant="ghost" onClick={() => setInputCollapsed(true)}>
                <ChevronUp className="w-3.5 h-3.5" />
              </Button>
            ) : null}
          </div>

          <Textarea
            rows={8}
            value={wordListInput}
            onChange={(e) => setWordListInput(e.target.value)}
            placeholder={
              'substantial\nimperative\nsteppe\tthảo nguyên, đồng cỏ khô\nraise an eyebrow\ttỏ vẻ ngạc nhiên hoặc nghi ngờ'
            }
          />

          {wordListInput.trim() ? (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-text-secondary">
              <Badge tone={parsedWordList.entries.length > 0 ? 'primary' : 'warning'}>
                {t.aiStudio.wordsDetectedCount.replace('{n}', String(parsedWordList.entries.length))}
              </Badge>
              {parsedWordList.withHints > 0 ? (
                <Badge tone="success">
                  {t.aiStudio.wordsWithHintsCount.replace('{n}', String(parsedWordList.withHints))}
                </Badge>
              ) : null}
              {parsedWordList.skippedLines > 0 ? (
                <span>
                  · {t.aiStudio.wordsSkippedLines.replace('{n}', String(parsedWordList.skippedLines))}
                </span>
              ) : null}
              {wordBatchCount > 1 ? (
                <span>
                  · {t.aiStudio.wordsAutoBatches.replace('{n}', String(wordBatchCount))}
                </span>
              ) : null}
            </div>
          ) : null}

          <Input
            value={wordListContext}
            onChange={(e) => setWordListContext(e.target.value)}
            placeholder={t.aiStudio.wordsContextPlaceholder}
          />

          <SystemPromptEditor task="word_list_generation" />

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              disabled={isBusy || !wordListInput.trim()}
              onClick={() => void handleRun()}
            >
              <Sparkles className="w-4 h-4" />
              {running ? stageText || t.common.loading : t.aiStudio.wordsRun}
            </Button>
            {isBusy ? (
              <Button variant="secondary" onClick={handleCancelRun}>
                <X className="w-3.5 h-3.5" />
                {t.aiStudio.cancelRun}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* ==================== 2. UNIFIED CONTENT EXTRACTOR ==================== */}
      {tab === 'extract' && (!previewState || !inputCollapsed) ? (
        <div className="max-w-3xl bg-surface border border-border rounded-card p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-base font-semibold">{t.aiStudio.extractTitle}</h2>
              <p className="text-xs text-text-secondary">{t.aiStudio.extractDesc}</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex p-1 rounded-[9px] bg-surface-secondary border border-border">
                <button
                  type="button"
                  onClick={() => setExtractMode('passage')}
                  className={`px-3 py-1 rounded-[6px] text-xs font-medium transition-ui ${
                    extractMode === 'passage'
                      ? 'bg-surface text-text-primary shadow-subtle'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {t.aiStudio.tabs.passage}
                </button>
                <button
                  type="button"
                  onClick={() => setExtractMode('transcript')}
                  className={`px-3 py-1 rounded-[6px] text-xs font-medium transition-ui ${
                    extractMode === 'transcript'
                      ? 'bg-surface text-text-primary shadow-subtle'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {t.aiStudio.tabs.transcript}
                </button>
              </div>
              {previewState ? (
                <Button size="sm" variant="ghost" onClick={() => setInputCollapsed(true)}>
                  <ChevronUp className="w-3.5 h-3.5" />
                </Button>
              ) : null}
            </div>
          </div>

          {/* Extraction depth control + sample IELTS passage loader */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-text-secondary font-medium">{t.aiStudio.depthLabel}:</span>
              <div className="inline-flex p-0.5 rounded-[8px] bg-surface-secondary border border-border">
                <button
                  type="button"
                  onClick={() => setExtractionDepth('deep')}
                  className={`px-2.5 py-1 rounded-[6px] text-xs font-medium transition-ui ${
                    extractionDepth === 'deep'
                      ? 'bg-primary text-primary-foreground shadow-subtle'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {t.aiStudio.depthDeep}
                </button>
                <button
                  type="button"
                  onClick={() => setExtractionDepth('standard')}
                  className={`px-2.5 py-1 rounded-[6px] text-xs font-medium transition-ui ${
                    extractionDepth === 'standard'
                      ? 'bg-primary text-primary-foreground shadow-subtle'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {t.aiStudio.depthStandard}
                </button>
              </div>
            </div>

            {extractMode === 'passage' ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={isBusy}
                onClick={() => {
                  setPassageTitle(SAMPLE_IELTS_PASSAGE.title);
                  setPassageInput(SAMPLE_IELTS_PASSAGE.text);
                  pushToast(t.aiStudio.sampleLoadedToast, 'info');
                }}
              >
                <BookOpen className="w-3.5 h-3.5 text-primary" />
                <span>{t.aiStudio.loadSamplePassage}</span>
              </Button>
            ) : null}
          </div>

          {extractMode === 'passage' ? (
            <>
              <Textarea
                rows={8}
                value={passageInput}
                onChange={(e) => setPassageInput(e.target.value)}
                placeholder={t.aiStudio.passagePlaceholder}
              />

              <div>
                <button
                  type="button"
                  onClick={() => setShowSourceMeta((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs text-text-secondary hover:text-text-primary transition-ui"
                >
                  {showSourceMeta ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>{t.aiStudio.sourceMetaToggle}</span>
                </button>
                {showSourceMeta ? (
                  <div className="mt-2">
                    <Input
                      value={passageTitle}
                      onChange={(e) => setPassageTitle(e.target.value)}
                      placeholder={t.aiStudio.passageSourceTitle}
                    />
                  </div>
                ) : null}
              </div>

              <SystemPromptEditor task="passage_extraction" />

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
                <span>
                  {passageInput.length.toLocaleString()} / 12,000 {t.aiStudio.charsLabel}
                </span>
                <div className="flex items-center gap-2">
                  {isBusy ? (
                    <Button variant="secondary" onClick={handleCancelRun}>
                      <X className="w-3.5 h-3.5" />
                      {t.aiStudio.cancelRun}
                    </Button>
                  ) : null}
                  <Button
                    variant="primary"
                    disabled={isBusy || passageInput.trim().length < 30}
                    onClick={() => void handleRun()}
                  >
                    <Sparkles className="w-4 h-4" />
                    {running ? stageText || t.common.loading : t.aiStudio.passageRun}
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <>
              {/* YouTube Auto-Import */}
              <div className="rounded-[11px] bg-surface-secondary/60 border border-border p-3.5 sm:p-4 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
                  <Link2 className="w-3.5 h-3.5 text-primary" />
                  <span>{t.aiStudio.youtubeLabel}</span>
                </div>
                <p className="text-[11px] text-text-secondary leading-relaxed">
                  {t.aiStudio.youtubeHint}
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <Input
                    value={youtubeInput}
                    onChange={(e) => setYoutubeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !isBusy && youtubeInput.trim()) {
                        e.preventDefault();
                        void handleYouTubeImport(true);
                      }
                    }}
                    placeholder={t.aiStudio.youtubePlaceholder}
                    className="flex-1"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    {isBusy ? (
                      <Button size="md" variant="secondary" onClick={handleCancelRun}>
                        <X className="w-3.5 h-3.5" />
                        {t.aiStudio.cancelRun}
                      </Button>
                    ) : (
                      <>
                        <Button
                          size="md"
                          variant="secondary"
                          disabled={!youtubeInput.trim()}
                          onClick={() => void handleYouTubeImport(false)}
                        >
                          {t.aiStudio.youtubeFetchOnly}
                        </Button>
                        <Button
                          size="md"
                          variant="primary"
                          disabled={!youtubeInput.trim()}
                          onClick={() => void handleYouTubeImport(true)}
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{t.aiStudio.youtubeFetchAndExtract}</span>
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                {fetchingYoutube && stageText ? (
                  <p className="text-[11px] font-medium text-primary animate-fade-in">
                    {stageText}
                  </p>
                ) : null}
                {youtubeNotice && !fetchingYoutube ? (
                  <div className="p-3 rounded-[9px] bg-warning-soft border border-warning/30 space-y-2.5 text-xs">
                    <p className="text-text-primary leading-relaxed">
                      {t.aiStudio.youtubeBlockedBanner}
                    </p>
                    {aiProvider !== 'private_deepinfra' ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={isBusy}
                          onClick={() => void handleYouTubeImport(true, { skipCaptions: true })}
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{t.aiStudio.youtubeAnalyzeDirectly}</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={isBusy}
                          onClick={() => void handleYouTubeTranscribe()}
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>{t.aiStudio.youtubeTranscribeDirectly}</span>
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[9px] bg-surface-secondary border border-border text-xs font-medium cursor-pointer hover:border-primary/50">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{t.aiStudio.transcriptPickFile}</span>
                    <input
                      type="file"
                      accept=".txt,.srt,.vtt"
                      className="hidden"
                      onChange={(e) => void handleTranscriptFile(e.target.files?.[0])}
                    />
                  </label>
                  {transcriptMeta ? (
                    <span className="inline-flex items-center gap-1.5 text-xs text-success font-medium">
                      <FileText className="w-3.5 h-3.5" />
                      {transcriptMeta}
                    </span>
                  ) : null}
                </div>

                <button
                  type="button"
                  onClick={() => setShowSourceMeta((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs text-text-secondary hover:text-text-primary transition-ui"
                >
                  {showSourceMeta ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>{t.aiStudio.sourceMetaToggle}</span>
                </button>
              </div>

              {showSourceMeta ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <Input
                    value={transcriptTitle}
                    onChange={(e) => setTranscriptTitle(e.target.value)}
                    placeholder={t.aiStudio.transcriptSourceTitle}
                  />
                  <Input
                    value={transcriptUrl}
                    onChange={(e) => setTranscriptUrl(e.target.value)}
                    placeholder={t.aiStudio.transcriptUrl}
                  />
                </div>
              ) : null}

              <Textarea
                rows={7}
                value={transcriptInput}
                onChange={(e) => setTranscriptInput(e.target.value)}
                placeholder={t.aiStudio.transcriptPlaceholder}
              />

              <SystemPromptEditor task="transcript_extraction" />

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
                <span>
                  {transcriptInput.length.toLocaleString()} {t.aiStudio.charsLabel}
                </span>
                <div className="flex items-center gap-2">
                  {isBusy ? (
                    <Button variant="secondary" onClick={handleCancelRun}>
                      <X className="w-3.5 h-3.5" />
                      {t.aiStudio.cancelRun}
                    </Button>
                  ) : null}
                  <Button
                    variant="primary"
                    disabled={isBusy || transcriptInput.trim().length < 30}
                    onClick={() => void handleRun()}
                  >
                    <Sparkles className="w-4 h-4" />
                    {running && !fetchingYoutube
                      ? stageText || t.common.loading
                      : t.aiStudio.transcriptRun}
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      ) : null}

      {/* ==================== 3. VOCABULARY QUALITY AUDIT ==================== */}
      {tab === 'audit' ? (
        <AuditWorkspace
          isBusy={isBusy}
          running={running}
          stageText={stageText}
          beginAbortableRun={beginAbortableRun}
          onCancelRun={handleCancelRun}
          setRunning={setRunning}
          setStageText={setStageText}
        />
      ) : null}

      {/* ==================== 4. LOCALIZED HISTORY ==================== */}
      {tab === 'history' ? (
        <div className="space-y-4">
          <div>
            <h2 className="text-base font-semibold">{t.aiStudio.historyTitle}</h2>
            <p className="text-xs text-text-secondary">{t.aiStudio.historyDesc}</p>
          </div>
          {aiHistory.length === 0 ? (
            <EmptyState
              icon={<History className="w-5 h-5" />}
              title={t.aiStudio.historyEmptyTitle}
              description={t.aiStudio.historyEmptyDesc}
            />
          ) : (
            <div className="bg-surface border border-border rounded-card overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-secondary/50 border-b border-border text-text-secondary">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">{t.aiStudio.historyCols.time}</th>
                    <th className="py-2.5 px-3 font-medium">{t.aiStudio.historyCols.task}</th>
                    <th className="py-2.5 px-3 font-medium">{t.aiStudio.historyCols.title}</th>
                    <th className="py-2.5 px-3 font-medium">{t.aiStudio.historyCols.model}</th>
                    <th className="py-2.5 px-3 font-medium">{t.aiStudio.historyCols.result}</th>
                    <th className="py-2.5 px-4 font-medium">{t.aiStudio.historyCols.status}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {aiHistory.map((h) => (
                    <tr key={h.id}>
                      <td className="py-2.5 px-4 font-mono text-text-secondary whitespace-nowrap">
                        {formatDateTime(h.created_at)}
                      </td>
                      <td className="py-2.5 px-3 font-medium">
                        {t.aiStudio.historyTasks[h.task_type] || h.task_type}
                      </td>
                      <td className="py-2.5 px-3 max-w-[220px] truncate">{h.input_title}</td>
                      <td className="py-2.5 px-3 font-mono text-text-secondary">{h.model}</td>
                      <td className="py-2.5 px-3 font-mono">
                        {h.saved_count}/{h.generated_count} {t.aiStudio.historySaved}
                      </td>
                      <td className="py-2.5 px-4">
                        <Badge
                          tone={
                            h.status === 'success'
                              ? 'success'
                              : h.status === 'cancelled'
                                ? 'warning'
                                : 'danger'
                          }
                        >
                          {t.aiStudio.historyStatuses[h.status]}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {/* Shared Preview Workspace */}
      {previewState ? (
        <GenerationPreview
          candidates={previewState.candidates}
          usageText={previewState.usageText}
          droppedCount={previewState.droppedCount}
          defaultSetTitle={previewState.defaultSetTitle}
          saving={saving}
          onChangeCandidates={(next) => setPreviewState({ ...previewState, candidates: next })}
          onSaveSelected={handleSaveSelected}
          onRegenerateOne={handleRegenerateOne}
          onCancel={() => {
            setPreviewState(null);
            setInputCollapsed(false);
          }}
        />
      ) : null}
    </PageContainer>
  );
}
