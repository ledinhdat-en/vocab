import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FolderPlus,
  Folder,
  Play,
  Download,
  Trash2,
  ArrowRight,
  Leaf,
  Cpu,
  Users,
  TrendingUp,
  Briefcase,
  Scale,
  GraduationCap,
  HeartPulse,
  Landmark,
  Building2,
  Activity,
  Compass,
  UserCheck,
  MessageCircle,
  BookOpen,
  MessageSquareQuote,
  GitMerge,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Textarea } from '@/components/ui/Input';
import { ProgressBar } from '@/components/ui/Progress';
import { Modal } from '@/components/ui/Dialog';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState } from '@/components/common/States';
import { useAppStore } from '@/stores/app.store';
import { usePracticeStore } from '@/stores/practice.store';
import { useUIStore } from '@/stores/ui.store';
import { getItemIdsForSet } from '@/core/services/VocabularyService';
import {
  CEFR_LEVELS,
  buildSmartGroups,
  findDuplicateSetGroups,
  type CefrLevel,
  type TopicId,
} from '@/core/services/SmartCategoryService';
import { downloadTextFile, exportItemsToCsv } from '@/core/services/ExportService';
import { useI18n } from '@/core/i18n/useI18n';

type CollectionsView = 'smart' | 'sets';

const TOPIC_ICONS: Record<TopicId, React.ComponentType<{ className?: string }>> = {
  environment: Leaf,
  technology: Cpu,
  economy: TrendingUp,
  work: Briefcase,
  society: Users,
  law_politics: Scale,
  education: GraduationCap,
  health: HeartPulse,
  culture: Landmark,
  urban: Building2,
  change_impact: Activity,
  reasoning: Compass,
  behavior: UserCheck,
  communication: MessageCircle,
  academic: BookOpen,
};

const CEFR_TONES: Record<CefrLevel, 'neutral' | 'primary' | 'warning' | 'success'> = {
  B1: 'neutral',
  B2: 'primary',
  C1: 'warning',
  C2: 'success',
};

export function CollectionsTab({ onSelectCollection }: { onSelectCollection: (filterId: string) => void }) {
  const navigate = useNavigate();
  const sets = useAppStore((s) => s.sets);
  const items = useAppStore((s) => s.items);
  const setLinks = useAppStore((s) => s.setLinks);
  const progressMap = useAppStore((s) => s.progressMap);
  const createSet = useAppStore((s) => s.createSet);
  const deleteSet = useAppStore((s) => s.deleteSet);
  const mergeDuplicateSets = useAppStore((s) => s.mergeDuplicateSets);
  const startNew = usePracticeStore((s) => s.startNew);
  const pushToast = useUIStore((s) => s.pushToast);
  const { t } = useI18n();

  const [view, setView] = useState<CollectionsView>('smart');
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [deletingSetId, setDeletingSetId] = useState<string | null>(null);
  const [mergeConfirmOpen, setMergeConfirmOpen] = useState(false);
  const [merging, setMerging] = useState(false);

  const smart = useMemo(() => buildSmartGroups(items, progressMap), [items, progressMap]);
  const duplicateGroups = useMemo(() => findDuplicateSetGroups(sets), [sets]);
  const removableDupCount = useMemo(
    () => duplicateGroups.reduce((sum, g) => sum + (g.length - 1), 0),
    [duplicateGroups]
  );

  const practiceGroup = (ids: Set<string>) => {
    if (!ids.size) return;
    const ok = startNew({
      modeOverride: 'collection',
      collectionItemIds: ids,
    });
    if (ok) navigate('/practice');
  };

  const handleCreate = async () => {
    if (!title.trim()) {
      pushToast(t.vocabulary.collectionName, 'warning');
      return;
    }
    await createSet(title.trim(), description.trim(), 'Personal');
    setTitle('');
    setDescription('');
    setCreateOpen(false);
    setView('sets');
    pushToast(t.vocabulary.createCollection, 'success');
  };

  const handleMergeDuplicates = async () => {
    setMerging(true);
    try {
      const res = await mergeDuplicateSets();
      setMergeConfirmOpen(false);
      if (res.removedSets > 0) {
        pushToast(`${t.vocabulary.mergeDoneToast} (-${res.removedSets})`, 'success');
      }
    } finally {
      setMerging(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Clean top bar: Smart vs Custom Sets switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-[10px] bg-surface-secondary border border-border">
          <button
            type="button"
            onClick={() => setView('smart')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[7px] text-xs font-medium transition-ui ${
              view === 'smart'
                ? 'bg-surface text-text-primary shadow-subtle'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-primary" />
            <span>{t.vocabulary.smartView}</span>
          </button>
          <button
            type="button"
            onClick={() => setView('sets')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[7px] text-xs font-medium transition-ui ${
              view === 'sets'
                ? 'bg-surface text-text-primary shadow-subtle'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            <Folder className="w-3.5 h-3.5" />
            <span>
              {t.vocabulary.customSetsView} ({sets.length})
            </span>
          </button>
        </div>

        <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
          <FolderPlus className="w-4 h-4" />
          {t.vocabulary.newCollection}
        </Button>
      </div>

      {/* ==================== SMART CATEGORIES VIEW ==================== */}
      {view === 'smart' ? (
        items.length === 0 ? (
          <EmptyState
            icon={<Sparkles className="w-5 h-5" />}
            title={t.vocabulary.noCollectionsTitle}
            description={t.vocabulary.noCollectionsDesc}
          />
        ) : (
          <div className="space-y-6">
            {/* CEFR Levels */}
            <section className="space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-text-primary">{t.vocabulary.byCefrTitle}</h2>
                <p className="text-xs text-text-secondary">{t.vocabulary.byCefrDesc}</p>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {smart.cefr.map((group) => {
                  const lvl = group.key as CefrLevel;
                  const pct = group.count ? Math.round((group.knownCount / group.count) * 100) : 0;
                  return (
                    <div
                      key={group.id}
                      className="bg-surface border border-border rounded-card p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <Badge tone={CEFR_TONES[lvl]}>{lvl}</Badge>
                          <span className="text-xs font-mono text-text-secondary">
                            {group.count} {t.common.words}
                          </span>
                        </div>
                        <div className="text-sm font-semibold text-text-primary">
                          {t.vocabulary.cefrLabels[lvl]}
                        </div>
                        <div className="space-y-1">
                          <ProgressBar value={pct} tone={lvl === 'C2' ? 'success' : 'primary'} />
                          <div className="text-[11px] text-text-secondary">
                            {t.vocabulary.knownOf}:{' '}
                            <strong className="text-text-primary font-mono">
                              {group.knownCount}/{group.count}
                            </strong>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-1.5 pt-2.5 border-t border-border">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={group.count === 0}
                          onClick={() => practiceGroup(group.itemIds)}
                        >
                          <Play className="w-3.5 h-3.5" />
                          {t.vocabulary.studyShort}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={group.count === 0}
                          onClick={() => onSelectCollection(group.id)}
                        >
                          {t.vocabulary.viewWords}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Real-world Domain Topics */}
            {smart.domainTopics.length > 0 ? (
              <section className="space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-text-primary">{t.vocabulary.byTopicTitle}</h2>
                  <p className="text-xs text-text-secondary">{t.vocabulary.byTopicDesc}</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {smart.domainTopics.map((group) => {
                    const topicId = group.key as TopicId;
                    const Icon = TOPIC_ICONS[topicId];
                    const pct = group.count ? Math.round((group.knownCount / group.count) * 100) : 0;
                    const presentLevels = CEFR_LEVELS.filter((l) => (group.cefrBreakdown[l] || 0) > 0);
                    return (
                      <div
                        key={group.id}
                        className="bg-surface border border-border rounded-card p-4 sm:p-5 flex flex-col justify-between gap-3.5"
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-8 h-8 rounded-[9px] bg-primary-soft text-primary flex items-center justify-center shrink-0">
                                <Icon className="w-4 h-4" />
                              </div>
                              <h3 className="text-sm font-semibold text-text-primary truncate">
                                {t.vocabulary.topicLabels[topicId]}
                              </h3>
                            </div>
                            <span className="text-xs font-mono text-text-secondary shrink-0">
                              {group.count} {t.common.words}
                            </span>
                          </div>

                          <div className="flex flex-wrap gap-1">
                            {presentLevels.map((lvl) => (
                              <span
                                key={lvl}
                                className="px-1.5 py-0.5 rounded bg-surface-secondary text-[10px] font-mono font-medium text-text-secondary"
                              >
                                {lvl}: {group.cefrBreakdown[lvl]}
                              </span>
                            ))}
                          </div>

                          <div className="space-y-1">
                            <ProgressBar value={pct} tone="primary" />
                            <div className="text-[11px] text-text-secondary">
                              {t.vocabulary.knownOf}:{' '}
                              <strong className="text-text-primary font-mono">
                                {group.knownCount}/{group.count}
                              </strong>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-3 border-t border-border">
                          <Button size="sm" variant="secondary" onClick={() => practiceGroup(group.itemIds)}>
                            <Play className="w-3.5 h-3.5" />
                            {t.vocabulary.studyShort}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => onSelectCollection(group.id)}>
                            {t.vocabulary.viewWords}
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {/* Academic Thinking & Expression Topics */}
            {smart.academicTopics.length > 0 ? (
              <section className="space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-text-primary">
                    {t.vocabulary.byAcademicSkillsTitle}
                  </h2>
                  <p className="text-xs text-text-secondary">{t.vocabulary.byAcademicSkillsDesc}</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {smart.academicTopics.map((group) => {
                    const topicId = group.key as TopicId;
                    const Icon = TOPIC_ICONS[topicId];
                    const pct = group.count ? Math.round((group.knownCount / group.count) * 100) : 0;
                    const presentLevels = CEFR_LEVELS.filter((l) => (group.cefrBreakdown[l] || 0) > 0);
                    return (
                      <div
                        key={group.id}
                        className="bg-surface border border-border rounded-card p-4 sm:p-5 flex flex-col justify-between gap-3.5"
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-8 h-8 rounded-[9px] bg-surface-secondary text-primary flex items-center justify-center shrink-0">
                                <Icon className="w-4 h-4" />
                              </div>
                              <h3 className="text-sm font-semibold text-text-primary truncate">
                                {t.vocabulary.topicLabels[topicId]}
                              </h3>
                            </div>
                            <span className="text-xs font-mono text-text-secondary shrink-0">
                              {group.count} {t.common.words}
                            </span>
                          </div>

                          <div className="flex flex-wrap gap-1">
                            {presentLevels.map((lvl) => (
                              <span
                                key={lvl}
                                className="px-1.5 py-0.5 rounded bg-surface-secondary text-[10px] font-mono font-medium text-text-secondary"
                              >
                                {lvl}: {group.cefrBreakdown[lvl]}
                              </span>
                            ))}
                          </div>

                          <div className="space-y-1">
                            <ProgressBar value={pct} tone="primary" />
                            <div className="text-[11px] text-text-secondary">
                              {t.vocabulary.knownOf}:{' '}
                              <strong className="text-text-primary font-mono">
                                {group.knownCount}/{group.count}
                              </strong>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-3 border-t border-border">
                          <Button size="sm" variant="secondary" onClick={() => practiceGroup(group.itemIds)}>
                            <Play className="w-3.5 h-3.5" />
                            {t.vocabulary.studyShort}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => onSelectCollection(group.id)}>
                            {t.vocabulary.viewWords}
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {/* Phrases & Structures */}
            {smart.phrases ? (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold text-text-primary">{t.vocabulary.byTypeTitle}</h2>
                <div className="bg-surface border border-border rounded-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-[10px] bg-primary-soft text-primary flex items-center justify-center shrink-0">
                      <MessageSquareQuote className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-text-primary">
                        {t.vocabulary.phrasesLabel}
                      </div>
                      <div className="text-xs text-text-secondary">{t.vocabulary.phrasesDesc}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs font-mono text-text-secondary">
                      {smart.phrases.knownCount}/{smart.phrases.count} {t.common.words}
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => practiceGroup(smart.phrases!.itemIds)}
                    >
                      <Play className="w-3.5 h-3.5" />
                      {t.vocabulary.studyShort}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => onSelectCollection(smart.phrases!.id)}>
                      {t.vocabulary.viewWords}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              </section>
            ) : null}
          </div>
        )
      ) : (
        /* ==================== CUSTOM COLLECTIONS VIEW ==================== */
        <div className="space-y-4">
          {removableDupCount > 0 ? (
            <div className="p-3.5 rounded-card bg-warning-soft border border-warning/30 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs">
                <div className="font-semibold text-text-primary">
                  {t.vocabulary.duplicateBannerTitle} ({removableDupCount})
                </div>
                <p className="text-text-secondary">{t.vocabulary.duplicateBannerDesc}</p>
              </div>
              <Button size="sm" variant="primary" onClick={() => setMergeConfirmOpen(true)}>
                <GitMerge className="w-3.5 h-3.5" />
                {t.vocabulary.mergeDuplicatesBtn}
              </Button>
            </div>
          ) : null}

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
                        <p className="text-xs text-text-secondary/70">{s.source || t.vocabulary.customSetsView}</p>
                      )}
                      <div className="text-[11px] text-text-secondary pt-1">
                        {t.vocabulary.knownOf}:{' '}
                        <strong className="text-text-primary">{knownCount}</strong>/{members.length}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-border">
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={members.length === 0}
                          onClick={() => practiceGroup(ids)}
                        >
                          <Play className="w-3.5 h-3.5" />
                          {t.vocabulary.studyShort}
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={t.common.export}
                          onClick={() => {
                            const csv = exportItemsToCsv(members, progressMap);
                            downloadTextFile(
                              `${s.title.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}.csv`,
                              csv,
                              'text/csv'
                            );
                          }}
                        >
                          <Download className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={t.common.delete}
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
            <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-text-secondary">{t.vocabulary.collectionDesc}</span>
            <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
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
        open={mergeConfirmOpen}
        onOpenChange={setMergeConfirmOpen}
        title={t.vocabulary.mergeConfirmTitle}
        description={`${t.vocabulary.mergeConfirmDesc} (${sets.length} → ${sets.length - removableDupCount})`}
        confirmLabel={merging ? t.common.saving : t.vocabulary.mergeDuplicatesBtn}
        onConfirm={() => void handleMergeDuplicates()}
      />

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
          pushToast(t.common.done, 'info');
        }}
      />
    </div>
  );
}
