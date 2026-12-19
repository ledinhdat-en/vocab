import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Play,
  RotateCcw,
  Plus,
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ArrowRight,
  Folder,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
} from 'recharts';
import { PageContainer } from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ProgressBar } from '@/components/ui/Progress';
import { EmptyState } from '@/components/common/States';
import { useAppStore } from '@/stores/app.store';
import { usePracticeStore } from '@/stores/practice.store';
import { useUIStore } from '@/stores/ui.store';
import { LearningEngine } from '@/features/practice/LearningEngine';
import { PRACTICE_MODES } from '@/core/domain/practice';
import { todayKey } from '@/core/utils/date';
import { useI18n } from '@/core/i18n/useI18n';

export function OverviewPage() {
  const navigate = useNavigate();
  const items = useAppStore((s) => s.items);
  const sets = useAppStore((s) => s.sets);
  const progressMap = useAppStore((s) => s.progressMap);
  const logs = useAppStore((s) => s.logs);
  const sessions = useAppStore((s) => s.sessions);
  const settings = useAppStore((s) => s.settings);
  const migrationSummary = useAppStore((s) => s.migrationSummary);

  const startNew = usePracticeStore((s) => s.startNew);
  const resumeSaved = usePracticeStore((s) => s.resumeSaved);
  const openQuickAdd = useUIStore((s) => s.openQuickAdd);
  const openWordDetail = useUIStore((s) => s.openWordDetail);
  const pushToast = useUIStore((s) => s.pushToast);
  const { lang, t } = useI18n();

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? t.overview.morning : hour < 18 ? t.overview.afternoon : t.overview.evening;

  const activeSession = useMemo(
    () => sessions.find((s) => s.status === 'active' && !s.completed && s.index < s.queue.length),
    [sessions]
  );

  const stats = useMemo(() => {
    let newCount = 0;
    let learningCount = 0;
    let knownCount = 0;
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    let addedThisWeek = 0;

    for (const item of items) {
      const st = progressMap[item.id]?.status || 'new';
      if (st === 'new') newCount += 1;
      else if (st === 'learning') learningCount += 1;
      else knownCount += 1;
      if (new Date(item.created_at).getTime() >= weekAgo) addedThisWeek += 1;
    }

    const dueCount = LearningEngine.getDueItems(items, progressMap).length;
    const weakWords = LearningEngine.getWeakWords(items, progressMap, logs);

    const today = todayKey();
    const todayCount = logs.filter((l) => l.answered_at.startsWith(today)).length;
    const goal = Math.max(1, settings.dailyGoal || settings.questionsPerSession || 20);
    const goalPct = Math.min(100, Math.round((todayCount / goal) * 100));

    const recentLogs = logs.slice(-50);
    const recentAcc = recentLogs.length
      ? Math.round((recentLogs.filter((l) => l.is_correct).length / recentLogs.length) * 100)
      : null;

    const activity = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = todayKey(d);
      const count = logs.filter((l) => l.answered_at.startsWith(key)).length;
      activity.push({
        day: d.toLocaleDateString(lang === 'en' ? 'en-US' : 'vi-VN', { weekday: 'short' }),
        count,
      });
    }

    const modePerf = PRACTICE_MODES.map((m) => {
      const mLogs = logs.filter((l) => l.mode === m);
      const acc = mLogs.length
        ? Math.round((mLogs.filter((l) => l.is_correct).length / mLogs.length) * 100)
        : null;
      return { mode: m, label: t.modes[m].label, count: mLogs.length, acc };
    });

    return {
      total: items.length,
      newCount,
      learningCount,
      knownCount,
      addedThisWeek,
      dueCount,
      weakWords,
      todayCount,
      goal,
      goalPct,
      recentAcc,
      activity,
      modePerf,
    };
  }, [items, progressMap, logs, settings.dailyGoal, settings.questionsPerSession, lang, t]);

  const dateLabel = new Date().toLocaleDateString(lang === 'en' ? 'en-US' : 'vi-VN', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const handleStart = (override: string | null = null) => {
    const ok = startNew({ modeOverride: override });
    if (ok) navigate('/practice');
    else pushToast(override === 'weak' ? t.practice.noWeakTitle : t.overview.emptyTitle, 'info');
  };

  const handleResume = () => {
    if (!activeSession) return;
    if (resumeSaved(activeSession)) navigate('/practice');
  };

  if (items.length === 0) {
    return (
      <PageContainer narrow>
        <div className="space-y-6">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">{greeting}</h2>
            <p className="text-xs text-text-secondary mt-0.5 capitalize">{dateLabel}</p>
          </div>
          <EmptyState
            icon={<BookOpen className="w-5 h-5" />}
            title={t.overview.emptyTitle}
            description={t.overview.emptyDesc}
            action={
              <div className="flex gap-2">
                <Button variant="primary" onClick={() => openQuickAdd()}>
                  <Plus className="w-4 h-4" />
                  {t.overview.addFirstWord}
                </Button>
                <Button variant="secondary" onClick={() => navigate('/ai-studio')}>
                  {t.overview.openAIStudio}
                </Button>
              </div>
            }
          />
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-text-primary">{greeting}</h2>
          <p className="text-xs text-text-secondary mt-0.5 capitalize">{dateLabel}</p>
        </div>
        {stats.todayCount >= stats.goal ? (
          <Badge tone="success">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {t.overview.goalDoneBadge}
          </Badge>
        ) : null}
      </div>

      {migrationSummary ? (
        <div className="px-4 py-2.5 rounded-card bg-primary-soft border border-primary/20 text-xs text-text-primary font-medium">
          {migrationSummary}
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="lg:col-span-2 bg-surface border border-border rounded-card p-4 sm:p-6 flex flex-col justify-between gap-5 sm:gap-6">
          <div className="space-y-1">
            <div className="text-xs font-medium text-text-secondary uppercase tracking-wider">
              {t.overview.dueSectionLabel}
            </div>
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2 pt-1">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-semibold tracking-tight text-text-primary">
                  {stats.dueCount}
                </span>
                <span className="text-sm text-text-secondary">{t.overview.dueWords}</span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-xl font-semibold text-primary">{stats.newCount}</span>
                <span className="text-xs text-text-secondary">{t.overview.newWords}</span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-xl font-semibold text-warning">{stats.weakWords.length}</span>
                <span className="text-xs text-text-secondary">{t.overview.weakWords}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3">
            {activeSession ? (
              <>
                <Button size="lg" variant="primary" className="w-full sm:w-auto h-12 sm:h-11" onClick={handleResume}>
                  <RotateCcw className="w-4 h-4" />
                  {t.overview.resumeSession} ({activeSession.index}/{activeSession.queue.length})
                </Button>
                <Button size="lg" variant="outline" className="w-full sm:w-auto h-11" onClick={() => handleStart(null)}>
                  {t.overview.startNewSession}
                </Button>
              </>
            ) : (
              <>
                <Button size="lg" variant="primary" className="w-full sm:w-auto h-12 sm:h-11" onClick={() => handleStart(null)}>
                  <Play className="w-4 h-4" />
                  {t.overview.startReviewing}
                </Button>
                {stats.weakWords.length > 0 ? (
                  <Button size="lg" variant="outline" className="w-full sm:w-auto h-11" onClick={() => handleStart('weak')}>
                    {t.overview.practiceWeak} ({stats.weakWords.length})
                  </Button>
                ) : null}
              </>
            )}
          </div>
        </section>

        <section className="bg-surface border border-border rounded-card p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-medium text-text-secondary uppercase tracking-wider">
              {t.overview.todayProgress}
            </div>
            <div className="text-2xl font-semibold tracking-tight text-text-primary">
              {stats.todayCount}{' '}
              <span className="text-base font-normal text-text-secondary">
                / {stats.goal} {t.common.questions}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <ProgressBar
              value={stats.goalPct}
              tone={stats.goalPct >= 100 ? 'success' : 'primary'}
              height="h-2.5"
            />
            <div className="flex items-center justify-between text-xs text-text-secondary">
              <span>
                {stats.todayCount >= stats.goal
                  ? t.overview.goalDoneText
                  : `${t.overview.remaining} ${stats.goal - stats.todayCount} ${t.common.questions}`}
              </span>
              <span>
                {t.overview.accuracy}:{' '}
                <strong className="text-text-primary">
                  {stats.recentAcc !== null ? `${stats.recentAcc}%` : '—'}
                </strong>
              </span>
            </div>
          </div>
        </section>
      </div>

      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <MetricCard label={t.overview.totalWords} value={stats.total} hint={`+${stats.addedThisWeek} ${t.overview.thisWeek}`} />
        <MetricCard label={t.common.status.new} value={stats.newCount} tone="neutral" />
        <MetricCard label={t.common.status.learning} value={stats.learningCount} tone="primary" />
        <MetricCard
          label={t.common.status.known}
          value={stats.knownCount}
          tone="success"
          hint={
            <span className="inline-flex items-center gap-1">
              <Folder className="w-3 h-3" /> {sets.length} {t.common.collections}
            </span>
          }
        />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-surface border border-border rounded-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold tracking-tight">{t.overview.weakTitle}</h3>
              <p className="text-xs text-text-secondary">{t.overview.weakSubtitle}</p>
            </div>
            {stats.weakWords.length > 0 ? (
              <Button size="sm" variant="secondary" onClick={() => navigate('/practice?tab=weak')}>
                {t.overview.viewAll}
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            ) : null}
          </div>

          {stats.weakWords.length === 0 ? (
            <div className="py-6 text-center text-xs text-text-secondary bg-surface-secondary/60 rounded-[10px]">
              {t.overview.noWeak}
            </div>
          ) : (
            <div className="divide-y divide-border">
              {stats.weakWords.slice(0, 5).map((w) => (
                <div
                  key={w.item_id}
                  className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <button
                    onClick={() => openWordDetail(w.item_id)}
                    className="min-w-0 text-left hover:opacity-80 transition-ui"
                  >
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-3.5 h-3.5 text-warning shrink-0" />
                      <span className="text-sm font-medium text-text-primary truncate">
                        {w.item.term}
                      </span>
                    </div>
                    <div className="text-xs text-text-secondary truncate pl-5">
                      {w.item.meanings_vi.join(', ')}
                    </div>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge tone={w.accuracy < 50 ? 'danger' : 'warning'}>{w.accuracy}%</Badge>
                    <span className="text-[11px] font-mono text-text-secondary">
                      {w.wrongCount} {t.overview.wrongShort}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-surface border border-border rounded-card p-5 space-y-4">
          <div>
            <h3 className="text-base font-semibold tracking-tight">{t.overview.perfTitle}</h3>
            <p className="text-xs text-text-secondary">{t.overview.perfSubtitle}</p>
          </div>
          {logs.length === 0 ? (
            <div className="py-6 text-center text-xs text-text-secondary bg-surface-secondary/60 rounded-[10px]">
              {t.overview.noPerf}
            </div>
          ) : (
            <div className="space-y-3">
              {stats.modePerf.map((m) => (
                <div key={m.mode} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-text-primary">
                      {m.label}{' '}
                      <span className="text-text-secondary font-normal">({m.count})</span>
                    </span>
                    <span className="font-mono font-medium text-text-primary">
                      {m.acc !== null ? `${m.acc}%` : '—'}
                    </span>
                  </div>
                  <ProgressBar
                    value={m.acc ?? 0}
                    tone={m.acc !== null && m.acc >= 80 ? 'success' : m.acc !== null && m.acc < 60 ? 'warning' : 'primary'}
                    height="h-1.5"
                  />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {logs.length > 0 ? (
        <section className="bg-surface border border-border rounded-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold tracking-tight">{t.overview.weeklyTitle}</h3>
              <p className="text-xs text-text-secondary">{t.overview.weeklySubtitle}</p>
            </div>
            <Badge tone="neutral">
              {t.overview.totalTurns}: {logs.length} {t.common.turns}
            </Badge>
          </div>
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.activity} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                <XAxis
                  dataKey="day"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--color-text-secondary)', fontSize: 12 }}
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--color-text-secondary)', fontSize: 11 }}
                />
                <RechartsTooltip
                  cursor={{ fill: 'var(--color-surface-secondary)' }}
                  contentStyle={{
                    backgroundColor: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: 'var(--color-text-primary)',
                  }}
                />
                <Bar dataKey="count" name={t.common.questions} fill="var(--color-primary)" radius={[6, 6, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      ) : null}
    </PageContainer>
  );
}

function MetricCard({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: number;
  hint?: React.ReactNode;
  tone?: 'neutral' | 'primary' | 'success';
}) {
  const valueClass =
    tone === 'primary'
      ? 'text-primary'
      : tone === 'success'
        ? 'text-success'
        : 'text-text-primary';
  return (
    <div className="bg-surface border border-border rounded-card p-4 space-y-1">
      <div className="text-xs text-text-secondary">{label}</div>
      <div className={`text-2xl font-semibold tracking-tight ${valueClass}`}>{value}</div>
      {hint ? <div className="text-[11px] text-text-secondary">{hint}</div> : null}
    </div>
  );
}
