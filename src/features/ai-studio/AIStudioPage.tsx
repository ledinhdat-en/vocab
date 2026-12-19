import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Sparkles, Upload, History, AlertTriangle, Settings2, FileText, Link2 } from 'lucide-react';
import { PageContainer } from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Textarea } from '@/components/ui/Input';
import { EmptyState } from '@/components/common/States';
import { useAppStore } from '@/stores/app.store';
import { useUIStore } from '@/stores/ui.store';
import { aiService } from '@/infrastructure/ai/AIService';
import type { AICandidateItem } from '@/core/domain/ai';
import { createManualVocabularyItem } from '@/core/services/VocabularyService';
import { parseTranscriptText } from '@/core/utils/transcript';
import { extractYouTubeVideoId, toCanonicalYouTubeUrl } from '@/core/utils/youtube';
import { fetchYouTubeTranscript } from '@/infrastructure/ai/youtubeTranscript';
import { formatDateTime } from '@/core/utils/date';
import { getErrorMessage } from '@/core/utils/errors';
import { GenerationPreview } from './GenerationPreview';
import { SystemPromptEditor } from './SystemPromptEditor';
import { useI18n } from '@/core/i18n/useI18n';

type StudioTab = 'enrich' | 'words' | 'passage' | 'transcript' | 'history';

export function AIStudioPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as StudioTab) || 'enrich';
  const [tab, setTab] = useState<StudioTab>(
    ['enrich', 'words', 'passage', 'transcript', 'history'].includes(initialTab)
      ? initialTab
      : 'enrich'
  );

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
  const [enrichTerm, setEnrichTerm] = useState(searchParams.get('term') || '');
  const [enrichContext, setEnrichContext] = useState('');
  const [wordListInput, setWordListInput] = useState('');
  const [wordListTitle, setWordListTitle] = useState('AI Word List');
  const [passageInput, setPassageInput] = useState('');
  const [passageTitle, setPassageTitle] = useState('IELTS Reading Extracted');
  const [transcriptInput, setTranscriptInput] = useState('');
  const [transcriptTitle, setTranscriptTitle] = useState('Video / Lecture Transcript');
  const [transcriptUrl, setTranscriptUrl] = useState('');
  const [transcriptMeta, setTranscriptMeta] = useState<string | null>(null);
  const [youtubeInput, setYoutubeInput] = useState('');
  const [fetchingYoutube, setFetchingYoutube] = useState(false);
  const [youtubeNotice, setYoutubeNotice] = useState<{
    title: string;
    canonicalUrl: string;
    videoId: string;
  } | null>(null);

  // Runtime state
  const [running, setRunning] = useState(false);
  const [stageText, setStageText] = useState('');
  const [saving, setSaving] = useState(false);
  const [previewState, setPreviewState] = useState<{
    historyId: string;
    candidates: AICandidateItem[];
    usageText: string;
    droppedCount: number;
    defaultSetTitle: string;
    sourceType: 'passage' | 'transcript' | 'manual';
    sourceTitle: string;
    sourceUrl?: string;
  } | null>(null);

  useEffect(() => {
    const paramTerm = searchParams.get('term');
    if (paramTerm) setEnrichTerm(paramTerm);
    const paramTab = searchParams.get('tab') as StudioTab | null;
    if (paramTab && ['enrich', 'words', 'passage', 'transcript', 'history'].includes(paramTab)) {
      setTab(paramTab);
    }
  }, [searchParams]);

  const needsSessionKey =
    (aiProvider === 'private_gemini' && !sessionGeminiKey) ||
    (aiProvider === 'private_deepinfra' && !sessionDeepInfraKey);

  const activeProviderLabel =
    aiProvider === 'pool_gemini'
      ? `Pool Gemini · ${geminiModel}`
      : aiProvider === 'private_gemini'
        ? `Gemini BYOK · ${geminiModel}`
        : `DeepInfra BYOK · ${deepInfraModel}`;

  const changeTab = (next: StudioTab) => {
    setTab(next);
    setPreviewState(null);
    setSearchParams({ tab: next });
  };

  const handleRun = async () => {
    setRunning(true);
    setStageText('Đang chuẩn bị...');
    try {
      const cfg = getAIRuntimeConfig();
      if (tab === 'enrich') {
        const res = await aiService.enrichSingleWord(enrichTerm, enrichContext, cfg, items, setStageText);
        setLastAIUsage(res.usageText);
        setPreviewState({
          historyId: res.historyId,
          candidates: res.candidates,
          usageText: res.usageText,
          droppedCount: res.droppedCount,
          defaultSetTitle: enrichContext ? 'Contextual Vocabulary' : 'Quick Enriched',
          sourceType: 'manual',
          sourceTitle: enrichTerm.trim(),
        });
      } else if (tab === 'words') {
        const res = await aiService.generateFromWordList(wordListInput, wordListTitle, cfg, items, setStageText);
        setLastAIUsage(res.usageText);
        setPreviewState({
          historyId: res.historyId,
          candidates: res.candidates,
          usageText: res.usageText,
          droppedCount: res.droppedCount,
          defaultSetTitle: wordListTitle.trim() || 'AI Word List',
          sourceType: 'manual',
          sourceTitle: wordListTitle.trim() || 'AI Word List',
        });
      } else if (tab === 'passage') {
        const res = await aiService.extractFromPassage(passageInput, passageTitle, cfg, items, setStageText);
        setLastAIUsage(res.usageText);
        setPreviewState({
          historyId: res.historyId,
          candidates: res.candidates,
          usageText: res.usageText,
          droppedCount: res.droppedCount,
          defaultSetTitle: passageTitle.trim() || 'IELTS Reading',
          sourceType: 'passage',
          sourceTitle: passageTitle.trim() || 'IELTS Reading',
        });
      } else if (tab === 'transcript') {
        const res = await aiService.extractFromTranscript(transcriptInput, transcriptTitle, cfg, items, setStageText);
        setLastAIUsage(res.usageText);
        setPreviewState({
          historyId: res.historyId,
          candidates: res.candidates,
          usageText: res.usageText,
          droppedCount: res.droppedCount,
          defaultSetTitle: transcriptTitle.trim() || 'Transcript Import',
          sourceType: 'transcript',
          sourceTitle: transcriptTitle.trim() || 'Transcript Import',
          sourceUrl: transcriptUrl.trim() || undefined,
        });
      }
      await refreshAIHistory();
    } catch (err) {
      await refreshAIHistory();
      pushToast(getErrorMessage(err, 'AI không thể hoàn thành tác vụ.'), 'error');
    } finally {
      setRunning(false);
      setStageText('');
    }
  };

  const handleRegenerateOne = async (cand: AICandidateItem) => {
    try {
      const res = await aiService.enrichSingleWord(cand.term, undefined, getAIRuntimeConfig(), items);
      const replacement = res.candidates[0];
      if (!replacement || !previewState) return;
      setPreviewState({
        ...previewState,
        candidates: previewState.candidates.map((c) =>
          c.tempId === cand.tempId ? { ...replacement, tempId: cand.tempId, selected: c.selected } : c
        ),
      });
      pushToast(`Đã tạo lại dữ liệu cho "${cand.term}".`, 'success');
    } catch (err) {
      pushToast(getErrorMessage(err, 'Không thể regenerate từ này.'), 'error');
    }
  };

  const handleSaveSelected = async (opts: { targetSetId: string | null; newSetTitle: string }) => {
    if (!previewState) return;
    const selected = previewState.candidates.filter((c) => c.selected);
    if (!selected.length) return;
    setSaving(true);
    try {
      const vocabItems = selected.map((c) =>
        createManualVocabularyItem({
          term: c.term,
          meaningsVi: c.meanings_vi,
          pos: c.pos,
          ipa: c.ipa,
          definitionEn: c.definition_en,
          collocations: c.collocations,
          synonyms: c.synonyms,
          antonyms: c.antonyms,
          examples: c.examples,
          tags: c.tags,
          difficulty: c.difficulty,
          sourceTitle: previewState.sourceTitle,
          sourceUrl: previewState.sourceUrl,
          sourceType: previewState.sourceType,
          aiGenerated: true,
          aiMeta: {
            generated_by: 'ai',
            provider: aiProvider,
            model: aiProvider === 'private_deepinfra' ? deepInfraModel : geminiModel,
            prompt_version: '2.0.0',
            generated_at: new Date().toISOString(),
            review_status: 'unreviewed',
          },
          forceNewId: c.isDuplicate,
        })
      );

      await saveBatchItems(vocabItems, opts.targetSetId, opts.newSetTitle || undefined);
      await aiService.markHistorySaved(previewState.historyId, vocabItems.length);
      await refreshAIHistory();
      pushToast(`Đã lưu ${vocabItems.length} từ vào kho cá nhân.`, 'success');
      setPreviewState(null);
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
    setTranscriptMeta(`Định dạng: ${parsed.format.toUpperCase()} · ${parsed.lineCount} dòng đã làm sạch`);
  };

  const handleYouTubeImport = async (autoExtract: boolean, opts?: { skipCaptions?: boolean }) => {
    const videoId = extractYouTubeVideoId(youtubeInput);
    if (!videoId) {
      pushToast(t.aiStudio.youtubeInvalidUrl, 'error');
      return;
    }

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
          setStageText
        );
        setLastAIUsage(fallbackRes.usageText);
        setPreviewState({
          historyId: fallbackRes.historyId,
          candidates: fallbackRes.candidates,
          usageText: fallbackRes.usageText,
          droppedCount: fallbackRes.droppedCount,
          defaultSetTitle: videoTitle,
          sourceType: 'transcript',
          sourceTitle: videoTitle,
          sourceUrl: canonicalUrl,
        });
        await refreshAIHistory();
        return;
      }

      const fetched = await fetchYouTubeTranscript(canonicalUrl);
      if (fetched.ok) {
        setTranscriptTitle(fetched.title);
        setTranscriptUrl(fetched.canonicalUrl);
        setTranscriptInput(fetched.text);
        const kindLabel = fetched.isAuto
          ? t.aiStudio.youtubeAutoLabel
          : t.aiStudio.youtubeManualLabel;
        const truncNote = fetched.truncated ? ` · ${t.aiStudio.youtubeTruncatedNote}` : '';
        setTranscriptMeta(`${fetched.language.toUpperCase()} (${kindLabel}) · ${fetched.lineCount}${truncNote}`);

        if (!autoExtract) {
          pushToast(t.aiStudio.youtubeLoadedToast, 'success');
          return;
        }

        const res = await aiService.extractFromTranscript(
          fetched.text,
          fetched.title,
          cfg,
          items,
          setStageText
        );
        setLastAIUsage(res.usageText);
        setPreviewState({
          historyId: res.historyId,
          candidates: res.candidates,
          usageText: res.usageText,
          droppedCount: res.droppedCount,
          defaultSetTitle: fetched.title || 'YouTube Transcript',
          sourceType: 'transcript',
          sourceTitle: fetched.title || 'YouTube Transcript',
          sourceUrl: fetched.canonicalUrl,
        });
        await refreshAIHistory();
        return;
      }

      // Handle auth error cleanly
      if (fetched.code === 'AUTH_REQUIRED') {
        pushToast(t.aiStudio.youtubeAuthRequired, 'error');
        return;
      }

      if (fetched.title) setTranscriptTitle(fetched.title);

      // Automatic fallback to native Gemini public YouTube video understanding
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
          setStageText
        );
        setLastAIUsage(res.usageText);
        setPreviewState({
          historyId: res.historyId,
          candidates: res.candidates,
          usageText: res.usageText,
          droppedCount: res.droppedCount,
          defaultSetTitle: titleForVideo,
          sourceType: 'transcript',
          sourceTitle: titleForVideo,
          sourceUrl: canonicalUrl,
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
      pushToast(getErrorMessage(err, t.common.errorTitle), 'error');
    } finally {
      setFetchingYoutube(false);
      setRunning(false);
      setStageText('');
    }
  };

  const handleYouTubeTranscribe = async () => {
    if (!youtubeNotice) return;
    setFetchingYoutube(true);
    setStageText(t.aiStudio.youtubeTranscribing);
    try {
      const cfg = getAIRuntimeConfig();
      const res = await aiService.transcribeYouTubeVideo(
        youtubeNotice.canonicalUrl,
        cfg,
        setStageText
      );
      setLastAIUsage(res.usageText);
      setTranscriptTitle(youtubeNotice.title);
      setTranscriptUrl(youtubeNotice.canonicalUrl);
      setTranscriptInput(res.text);
      setTranscriptMeta(`Gemini · ${res.model} · ${res.text.length.toLocaleString()} ${t.aiStudio.charsLabel}`);
      setYoutubeNotice(null);
      pushToast(t.aiStudio.youtubeTranscribedToast, 'success');
    } catch (err) {
      pushToast(getErrorMessage(err, t.common.errorTitle), 'error');
    } finally {
      setFetchingYoutube(false);
      setStageText('');
    }
  };

  const tabs: { id: StudioTab; label: string }[] = [
    { id: 'enrich', label: t.aiStudio.tabs.enrich },
    { id: 'words', label: t.aiStudio.tabs.words },
    { id: 'passage', label: t.aiStudio.tabs.passage },
    { id: 'transcript', label: t.aiStudio.tabs.transcript },
    { id: 'history', label: `${t.aiStudio.tabs.history} (${aiHistory.length})` },
  ];

  return (
    <PageContainer className="space-y-5">
      {/* Header row with provider chip */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border pb-px">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 sm:mx-0 sm:px-0">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => changeTab(t.id)}
              className={`px-3.5 py-2.5 text-sm font-medium border-b-2 transition-ui whitespace-nowrap ${
                tab === t.id
                  ? 'border-primary text-primary'
                  : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              {t.label}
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

      {/* Task Workspace */}
      {tab === 'enrich' ? (
        <div className="max-w-2xl bg-surface border border-border rounded-card p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold">{t.aiStudio.enrichTitle}</h2>
            <p className="text-xs text-text-secondary">{t.aiStudio.enrichDesc}</p>
          </div>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-text-secondary">{t.aiStudio.enrichTermLabel}</span>
            <Input
              value={enrichTerm}
              onChange={(e) => setEnrichTerm(e.target.value)}
              placeholder={t.quickAdd.termPlaceholder}
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-text-secondary">{t.aiStudio.enrichContextLabel}</span>
            <Textarea
              rows={2}
              value={enrichContext}
              onChange={(e) => setEnrichContext(e.target.value)}
              placeholder={t.aiStudio.enrichContextPlaceholder}
            />
          </label>
          <SystemPromptEditor task="quick_enrichment" />
          <Button variant="primary" disabled={running} onClick={() => void handleRun()}>
            <Sparkles className="w-4 h-4" />
            {running ? stageText || t.common.loading : t.aiStudio.enrichRun}
          </Button>
        </div>
      ) : null}

      {tab === 'words' ? (
        <div className="max-w-2xl bg-surface border border-border rounded-card p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold">{t.aiStudio.wordsTitle}</h2>
            <p className="text-xs text-text-secondary">{t.aiStudio.wordsDesc}</p>
          </div>
          <Input
            value={wordListTitle}
            onChange={(e) => setWordListTitle(e.target.value)}
            placeholder={t.aiStudio.wordsSetTitle}
          />
          <Textarea
            rows={6}
            value={wordListInput}
            onChange={(e) => setWordListInput(e.target.value)}
            placeholder={'substantial\nimperative\nmitigate\nubiquitous'}
          />
          <SystemPromptEditor task="word_list_generation" />
          <Button variant="primary" disabled={running} onClick={() => void handleRun()}>
            <Sparkles className="w-4 h-4" />
            {running ? stageText || t.common.loading : t.aiStudio.wordsRun}
          </Button>
        </div>
      ) : null}

      {tab === 'passage' ? (
        <div className="max-w-3xl bg-surface border border-border rounded-card p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold">{t.aiStudio.passageTitle}</h2>
            <p className="text-xs text-text-secondary">{t.aiStudio.passageDesc}</p>
          </div>
          <Input
            value={passageTitle}
            onChange={(e) => setPassageTitle(e.target.value)}
            placeholder={t.aiStudio.passageSourceTitle}
          />
          <Textarea
            rows={8}
            value={passageInput}
            onChange={(e) => setPassageInput(e.target.value)}
          />
          <SystemPromptEditor task="passage_extraction" />
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>{passageInput.length.toLocaleString()} / 12,000 {t.aiStudio.charsLabel}</span>
            <Button variant="primary" disabled={running} onClick={() => void handleRun()}>
              <Sparkles className="w-4 h-4" />
              {running ? stageText || t.common.loading : t.aiStudio.passageRun}
            </Button>
          </div>
        </div>
      ) : null}

      {tab === 'transcript' ? (
        <div className="max-w-3xl bg-surface border border-border rounded-card p-5 sm:p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-base font-semibold">{t.aiStudio.transcriptTitle}</h2>
            <p className="text-xs text-text-secondary">{t.aiStudio.transcriptDesc}</p>
          </div>

          {/* YouTube Auto-Import */}
          <div className="rounded-[11px] bg-surface-secondary/60 border border-border p-3.5 sm:p-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
              <Link2 className="w-3.5 h-3.5 text-primary" />
              <span>{t.aiStudio.youtubeLabel}</span>
            </div>
            <p className="text-[11px] text-text-secondary leading-relaxed">{t.aiStudio.youtubeHint}</p>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                value={youtubeInput}
                onChange={(e) => setYoutubeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !running && !fetchingYoutube && youtubeInput.trim()) {
                    e.preventDefault();
                    void handleYouTubeImport(true);
                  }
                }}
                placeholder={t.aiStudio.youtubePlaceholder}
                className="flex-1"
              />
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  size="md"
                  variant="secondary"
                  disabled={running || fetchingYoutube || !youtubeInput.trim()}
                  onClick={() => void handleYouTubeImport(false)}
                >
                  {t.aiStudio.youtubeFetchOnly}
                </Button>
                <Button
                  size="md"
                  variant="primary"
                  disabled={running || fetchingYoutube || !youtubeInput.trim()}
                  onClick={() => void handleYouTubeImport(true)}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{fetchingYoutube ? t.aiStudio.youtubeFetching : t.aiStudio.youtubeFetchAndExtract}</span>
                </Button>
              </div>
            </div>
            {fetchingYoutube && stageText ? (
              <p className="text-[11px] font-medium text-primary animate-fade-in">{stageText}</p>
            ) : null}
            {youtubeNotice && !fetchingYoutube ? (
              <div className="p-3 rounded-[9px] bg-warning-soft border border-warning/30 space-y-2.5 text-xs">
                <p className="text-text-primary leading-relaxed">{t.aiStudio.youtubeBlockedBanner}</p>
                {aiProvider !== 'private_deepinfra' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={running}
                      onClick={() => void handleYouTubeImport(true, { skipCaptions: true })}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{t.aiStudio.youtubeAnalyzeDirectly}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={running}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
          <div className="flex items-center gap-3 flex-wrap">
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
          <Textarea
            rows={7}
            value={transcriptInput}
            onChange={(e) => setTranscriptInput(e.target.value)}
          />
          <SystemPromptEditor task="transcript_extraction" />
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>{transcriptInput.length.toLocaleString()} {t.aiStudio.charsLabel}</span>
            <Button variant="primary" disabled={running} onClick={() => void handleRun()}>
              <Sparkles className="w-4 h-4" />
              {running ? stageText || t.common.loading : t.aiStudio.transcriptRun}
            </Button>
          </div>
        </div>
      ) : null}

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
                    <th className="py-2.5 px-4 font-medium">Thời gian</th>
                    <th className="py-2.5 px-3 font-medium">Tác vụ</th>
                    <th className="py-2.5 px-3 font-medium">Tiêu đề</th>
                    <th className="py-2.5 px-3 font-medium">Provider / Model</th>
                    <th className="py-2.5 px-3 font-medium">Kết quả</th>
                    <th className="py-2.5 px-4 font-medium">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {aiHistory.map((h) => (
                    <tr key={h.id}>
                      <td className="py-2.5 px-4 font-mono text-text-secondary whitespace-nowrap">
                        {formatDateTime(h.created_at)}
                      </td>
                      <td className="py-2.5 px-3 font-medium">{h.task_type}</td>
                      <td className="py-2.5 px-3 max-w-[200px] truncate">{h.input_title}</td>
                      <td className="py-2.5 px-3 font-mono text-text-secondary">{h.model}</td>
                      <td className="py-2.5 px-3 font-mono">
                        {h.saved_count}/{h.generated_count} saved
                      </td>
                      <td className="py-2.5 px-4">
                        <Badge tone={h.status === 'success' ? 'success' : h.status === 'cancelled' ? 'warning' : 'danger'}>
                          {h.status}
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
          onCancel={() => setPreviewState(null)}
        />
      ) : null}
    </PageContainer>
  );
}
