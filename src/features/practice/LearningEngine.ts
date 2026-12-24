import { MODES_META, type CustomPracticeConfig, type PracticeMode } from '@/core/domain/practice';
import type { PracticeLog, PracticeSessionQueueEntry, UserProgress, WeakWordEntry } from '@/core/domain/progress';
import type { VocabularyItem } from '@/core/domain/vocabulary';
import { uid } from '@/core/utils/id';
import { AudioEngine } from './AudioEngine';

export function createEmptyProgress(itemId: string, nowIso = new Date().toISOString()): UserProgress {
  return {
    item_id: itemId,
    status: 'new',
    correct: 0,
    wrong: 0,
    streak: 0,
    mastery: 0,
    needs_review: false,
    next_review: nowIso,
    mode_stats: {},
    had_known: false,
    timeout_count: 0,
    revision: 1,
    updated_at: nowIso,
  };
}

/**
 * Pure TypeScript port of LexiFlow v1 LearningEngine.
 * ALL spaced repetition intervals, mastery calculations, weak-word thresholds,
 * and adaptive mode selection formulas are preserved verbatim (P0 requirement).
 */
export const LearningEngine = {
  getEligibleModes(
    item: VocabularyItem | undefined,
    opts?: { canSpeak?: boolean }
  ): PracticeMode[] {
    if (!item) return ['multiple_choice'];
    const modes: PracticeMode[] = [];
    const hasMeanings = Array.isArray(item.meanings_vi) && item.meanings_vi.length > 0;
    const term = String(item.term || '').trim();
    const canSpeak = opts?.canSpeak ?? AudioEngine.canSpeak();

    if (hasMeanings) {
      modes.push('multiple_choice', 'active_recall');
    }
    if (term && canSpeak) {
      modes.push('listening');
    }
    if (term.length >= 3) {
      modes.push('missing_letters');
    }
    const ex = item.examples?.[0];
    if (ex && ex.en) {
      const target = String(ex.blank || term).trim().toLowerCase();
      if (target && ex.en.toLowerCase().includes(target)) {
        modes.push('context');
      }
    }
    if (Array.isArray(item.collocations) && item.collocations.length > 0) {
      modes.push('collocation');
    }

    return modes.length ? modes : ['multiple_choice'];
  },

  getDueItems(
    items: VocabularyItem[],
    progressMap: Record<string, UserProgress>,
    nowMs: number = Date.now()
  ): VocabularyItem[] {
    return items.filter((item) => {
      if (item.deleted_at) return false;
      const p = progressMap[item.id] ?? createEmptyProgress(item.id);
      if (p.status === 'new' || p.needs_review) return true;
      const dueTs = p.next_review ? new Date(p.next_review).getTime() : 0;
      return Number.isNaN(dueTs) || dueTs <= nowMs;
    });
  },

  /**
   * Summarizes the Active Learning Window (WIP cap) so importing 2,000+ words
   * never floods sessions with random unseen words before active words are mastered.
   */
  getLearningPoolStats(
    items: VocabularyItem[],
    progressMap: Record<string, UserProgress>,
    activeLearningCap = 25,
    nowMs: number = Date.now()
  ): {
    activeLearningCount: number;
    failedCount: number;
    dueReviewCount: number;
    newBacklogCount: number;
    knownCount: number;
    openNewSlots: number;
    cap: number;
  } {
    const cap = Math.max(5, Math.round(Number(activeLearningCap) || 25));
    let activeLearningCount = 0;
    let failedCount = 0;
    let dueReviewCount = 0;
    let newBacklogCount = 0;
    let knownCount = 0;

    for (const item of items) {
      if (item.deleted_at) continue;
      const p = progressMap[item.id];
      const status = p?.status || 'new';
      if (status === 'new') {
        newBacklogCount += 1;
        continue;
      }
      if (status === 'learning') activeLearningCount += 1;
      else if (status === 'known') knownCount += 1;

      if (p?.needs_review) {
        failedCount += 1;
        dueReviewCount += 1;
      } else {
        const dueTs = p?.next_review ? new Date(p.next_review).getTime() : 0;
        if (Number.isNaN(dueTs) || dueTs <= nowMs) {
          dueReviewCount += 1;
        }
      }
    }

    return {
      activeLearningCount,
      failedCount,
      dueReviewCount,
      newBacklogCount,
      knownCount,
      openNewSlots: Math.max(0, cap - activeLearningCount),
      cap,
    };
  },

  getWeakWords(
    items: VocabularyItem[],
    progressMap: Record<string, UserProgress>,
    logs?: PracticeLog[]
  ): (WeakWordEntry & { item: VocabularyItem; progress: UserProgress })[] {
    const timeoutsByItem = new Map<string, number>();
    if (logs?.length) {
      for (const l of logs) {
        if (l.is_timeout) {
          timeoutsByItem.set(l.item_id, (timeoutsByItem.get(l.item_id) || 0) + 1);
        }
      }
    }

    const weak: (WeakWordEntry & { item: VocabularyItem; progress: UserProgress })[] = [];

    for (const item of items) {
      if (item.deleted_at) continue;
      const p = progressMap[item.id] ?? createEmptyProgress(item.id);
      const total = (p.correct || 0) + (p.wrong || 0);
      if (total === 0) continue;
      const accuracy = Math.round(((p.correct || 0) / total) * 100);
      const timeoutCount = p.timeout_count ?? timeoutsByItem.get(item.id) ?? 0;
      const isLapsed = Boolean(p.had_known && p.needs_review);

      if (p.needs_review || accuracy < 75 || (p.wrong || 0) >= 2 || timeoutCount >= 2 || isLapsed) {
        let weakestMode: PracticeMode | null = null;
        let lowestAcc = 101;
        const stats = p.mode_stats || {};
        for (const [mKey, ms] of Object.entries(stats)) {
          if (!ms) continue;
          const mTotal = (ms.correct || 0) + (ms.wrong || 0);
          if (mTotal === 0) continue;
          const mAcc = Math.round(((ms.correct || 0) / mTotal) * 100);
          if (mAcc < lowestAcc) {
            lowestAcc = mAcc;
            weakestMode = mKey as PracticeMode;
          }
        }

        const reason = isLapsed
          ? 'Từng thuộc nhưng quên lại'
          : weakestMode && MODES_META[weakestMode] && lowestAcc < 80
            ? `Yếu ở ${MODES_META[weakestMode].label} (${lowestAcc}%)`
            : timeoutCount >= 2
              ? `Hết giờ ${timeoutCount} lần`
              : `Sai ${p.wrong || 0}/${total} lần`;

        weak.push({
          item,
          progress: p,
          item_id: item.id,
          accuracy,
          totalAttempts: total,
          wrongCount: p.wrong || 0,
          timeoutCount,
          weakestMode,
          lowestModeAccuracy: lowestAcc <= 100 ? lowestAcc : null,
          isLapsed,
          reason,
        });
      }
    }

    weak.sort((a, b) => a.accuracy - b.accuracy || b.wrongCount - a.wrongCount);
    return weak;
  },

  selectAdaptiveMode(
    item: VocabularyItem,
    progressMap: Record<string, UserProgress>,
    lastMode: PracticeMode | null = null,
    usedCounts: Partial<Record<PracticeMode, number>> = {},
    opts?: { canSpeak?: boolean; rng?: () => number; allowedModes?: PracticeMode[]; roundIndex?: number }
  ): PracticeMode {
    const rng = opts?.rng ?? Math.random;
    let eligible = this.getEligibleModes(item, { canSpeak: opts?.canSpeak });
    if (opts?.allowedModes && opts.allowedModes.length > 0) {
      const intersected = eligible.filter((m) => opts.allowedModes!.includes(m));
      if (intersected.length > 0) eligible = intersected;
    }

    const p = progressMap[item.id] ?? createEmptyProgress(item.id);
    const totalAttempts = (p.correct || 0) + (p.wrong || 0);
    // Round 0 of any new / never-studied word starts with 4-option multiple choice;
    // subsequent rounds in the same session escalate to active recall / listening / context!
    if ((opts?.roundIndex ?? 0) === 0 && (p.status === 'new' || totalAttempts === 0) && eligible.includes('multiple_choice')) {
      return 'multiple_choice';
    }

    const candidates =
      eligible.length > 1 && lastMode ? eligible.filter((m) => m !== lastMode) : eligible;
    const modeStats = p.mode_stats || {};

    let bestMode = candidates[0] ?? 'multiple_choice';
    let bestScore = Infinity;

    for (const m of candidates) {
      const count = usedCounts[m] || 0;
      const ms = modeStats[m];
      const mTotal = ms ? (ms.correct || 0) + (ms.wrong || 0) : 0;
      const accFactor = mTotal > 0 ? (ms?.correct || 0) / mTotal : 0.45;
      const score = count * 10 + accFactor * 3 + rng() * 1.5;
      if (score < bestScore) {
        bestScore = score;
        bestMode = m;
      }
    }
    return bestMode;
  },

  buildSessionQueue(params: {
    items: VocabularyItem[];
    progressMap: Record<string, UserProgress>;
    limit: number;
    activeLearningCap?: number;
    nowMs?: number;
    modeOverride?: string | null;
    defaultPracticeMode?: 'adaptive' | PracticeMode;
    customConfig?: CustomPracticeConfig;
    collectionItemIds?: Set<string>;
    logs?: PracticeLog[];
    canSpeak?: boolean;
    rng?: () => number;
  }): PracticeSessionQueueEntry[] {
    const rng = params.rng ?? Math.random;
    const nowMs = params.nowMs ?? Date.now();
    const maxQ = Math.max(1, Number(params.customConfig?.limit ?? params.limit) || 15);
    const cap = Math.max(5, Math.round(Number(params.activeLearningCap) || 25));
    let activeItems = params.items.filter((i) => !i.deleted_at);
    const shuffle = <T>(arr: T[]): T[] => [...arr].sort(() => rng() - 0.5);

    const practiceMode =
      params.modeOverride &&
      params.modeOverride !== 'weak' &&
      params.modeOverride !== 'due' &&
      params.modeOverride !== 'new' &&
      params.modeOverride !== 'recent' &&
      params.modeOverride !== 'collection'
        ? params.modeOverride
        : params.defaultPracticeMode || 'adaptive';

    // Apply collection & custom/mode filters first so priority bucketing operates on eligible items
    if (params.collectionItemIds) {
      activeItems = activeItems.filter((i) => params.collectionItemIds!.has(i.id));
    }

    if (params.customConfig) {
      const { statuses, difficultyMin, difficultyMax, modes } = params.customConfig;
      if (statuses.length > 0) {
        activeItems = activeItems.filter((i) =>
          statuses.includes(params.progressMap[i.id]?.status || 'new')
        );
      }
      if (typeof difficultyMin === 'number') {
        activeItems = activeItems.filter((i) => i.difficulty >= difficultyMin);
      }
      if (typeof difficultyMax === 'number') {
        activeItems = activeItems.filter((i) => i.difficulty <= difficultyMax);
      }
      if (modes.length > 0) {
        activeItems = activeItems.filter((item) =>
          this.getEligibleModes(item, { canSpeak: params.canSpeak }).some((m) => modes.includes(m))
        );
      }
    } else if (practiceMode !== 'adaptive' && practiceMode in MODES_META) {
      const m = practiceMode as PracticeMode;
      activeItems = activeItems.filter((item) =>
        this.getEligibleModes(item, { canSpeak: params.canSpeak }).includes(m)
      );
    }

    if (!activeItems.length) return [];

    let pool: VocabularyItem[] = [];
    const group = params.customConfig?.focusedGroup || params.modeOverride;
    const onlyNewRequested =
      group === 'new' ||
      (params.customConfig?.statuses?.length === 1 && params.customConfig.statuses[0] === 'new');

    if (group === 'weak') {
      pool = this.getWeakWords(activeItems, params.progressMap, params.logs).map((w) => w.item);
      if (!pool.length) return [];
    } else if (onlyNewRequested) {
      pool = [...activeItems]
        .filter((i) => (params.progressMap[i.id]?.status || 'new') === 'new')
        .sort((a, b) => a.difficulty - b.difficulty || b.created_at.localeCompare(a.created_at));
      if (!pool.length) return [];
    } else if (group === 'recent') {
      pool = [...activeItems]
        .filter((i) => {
          const p = params.progressMap[i.id];
          return p && p.correct + p.wrong > 0;
        })
        .sort((a, b) => {
          const ta = params.progressMap[a.id]?.updated_at || '';
          const tb = params.progressMap[b.id]?.updated_at || '';
          return tb.localeCompare(ta);
        });
      if (!pool.length) return [];
    } else {
      // Priority-tiered Active Learning Window + Focus Cohort Lock:
      // 1) Even if a user already has hundreds of `learning` words (e.g. 800+ from older sessions),
      //    lock onto a deterministic Focus Cohort of `cap` (15–60) words — prioritizing words
      //    actively drilled in the last 24h and words closest to graduating (`streak 2 -> 1 -> 0`) —
      //    so consecutive sessions repeat the SAME tight cohort until words graduate to `known`.
      // 2) Reserve a small share (up to ~20%) for due `known` reviews so mature words stay fresh.
      // 3) Only admit `new` backlog words when `allLearning.length < cap`.
      const allLearning: VocabularyItem[] = [];
      const dueKnown: VocabularyItem[] = [];
      const newBacklog: VocabularyItem[] = [];
      const futureKnown: VocabularyItem[] = [];

      const dueTsOf = (it: VocabularyItem) => {
        const nr = params.progressMap[it.id]?.next_review;
        if (!nr) return 0;
        const ts = new Date(nr).getTime();
        return Number.isNaN(ts) ? 0 : ts;
      };

      const updatedTsOf = (it: VocabularyItem) => {
        const up = params.progressMap[it.id]?.updated_at;
        if (!up) return 0;
        const ts = new Date(up).getTime();
        return Number.isNaN(ts) ? 0 : ts;
      };

      for (const item of activeItems) {
        const p = params.progressMap[item.id];
        const status = p?.status || 'new';
        if (status === 'new') {
          newBacklog.push(item);
          continue;
        }
        if (status === 'learning' || p?.needs_review) {
          allLearning.push(item);
          continue;
        }
        const dueTs = dueTsOf(item);
        if (dueTs <= nowMs) dueKnown.push(item);
        else futureKnown.push(item);
      }

      // Deterministic Focus Cohort ranking:
      // - Keep words practiced within the last 24h locked in the cohort until they graduate
      // - Prefer higher streak (streak 2 needs only 1 hit to graduate to `known`!)
      // - Then failed (`needs_review`), then most recently practiced, then stable id
      const recentCutoffMs = nowMs - 24 * 60 * 60 * 1000;
      allLearning.sort((a, b) => {
        const ua = updatedTsOf(a);
        const ub = updatedTsOf(b);
        const aRecent = ua >= recentCutoffMs ? 1 : 0;
        const bRecent = ub >= recentCutoffMs ? 1 : 0;
        if (aRecent !== bRecent) return bRecent - aRecent;

        const sa = params.progressMap[a.id]?.streak || 0;
        const sb = params.progressMap[b.id]?.streak || 0;
        if (sa !== sb) return sb - sa;

        const fa = params.progressMap[a.id]?.needs_review ? 1 : 0;
        const fb = params.progressMap[b.id]?.needs_review ? 1 : 0;
        if (fa !== fb) return fb - fa;

        if (ua !== ub) return ub - ua;
        return a.id.localeCompare(b.id);
      });

      const focusCohort = allLearning.slice(0, cap);

      // Inside the locked Focus Cohort, drill missed/due words first, then soonest-due waiting words
      const cohortFailed: VocabularyItem[] = [];
      const cohortDue: VocabularyItem[] = [];
      const cohortWaiting: VocabularyItem[] = [];
      for (const item of focusCohort) {
        const p = params.progressMap[item.id];
        if (p?.needs_review) cohortFailed.push(item);
        else if (dueTsOf(item) <= nowMs) cohortDue.push(item);
        else cohortWaiting.push(item);
      }
      cohortFailed.sort((a, b) => dueTsOf(a) - dueTsOf(b));
      cohortDue.sort((a, b) => dueTsOf(a) - dueTsOf(b));
      cohortWaiting.sort((a, b) => dueTsOf(a) - dueTsOf(b));

      dueKnown.sort((a, b) => dueTsOf(a) - dueTsOf(b));
      newBacklog.sort(
        (a, b) => a.difficulty - b.difficulty || b.created_at.localeCompare(a.created_at)
      );
      futureKnown.sort((a, b) => dueTsOf(a) - dueTsOf(b));

      const openSlots = Math.max(0, cap - allLearning.length);
      const admittedNew = newBacklog.slice(0, openSlots);

      // Cap due `known` reviews per session when actively drilling a learning cohort
      // so mature reviews stay healthy without hijacking repetition of the active cohort
      const maxKnownShare =
        focusCohort.length > 0 ? Math.max(2, Math.floor(maxQ * 0.2)) : maxQ;
      const selectedDueKnown = dueKnown.slice(0, maxKnownShare);
      const overflowDueKnown = dueKnown.slice(maxKnownShare);

      if (group === 'due') {
        pool = [
          ...cohortFailed,
          ...cohortDue,
          ...selectedDueKnown,
          ...admittedNew,
          ...cohortWaiting,
          ...overflowDueKnown,
        ];
      } else {
        const cohortOrdered = [...cohortFailed, ...cohortDue, ...cohortWaiting];
        if (openSlots === 0 && cohortOrdered.length > 0) {
          pool = [...cohortOrdered, ...selectedDueKnown, ...overflowDueKnown, ...futureKnown];
        } else {
          pool = [
            ...cohortFailed,
            ...cohortDue,
            ...selectedDueKnown,
            ...admittedNew,
            ...cohortWaiting,
            ...overflowDueKnown,
            ...futureKnown,
          ];
        }
      }

      // Keep priority order before slicing the mini-batch for multi-round repetition
      pool = pool.slice(0, maxQ);
    }

    if (!pool.length) return [];

    // Multi-round in-session drill:
    // For sessions of 9+ questions, pick a tight mini-batch (~maxQ / 2.5 words, e.g. 6 words for 15 Qs)
    // and repeat them across 2–3 interleaved rounds inside the SAME session so every word is
    // actually reinforced 2–3x immediately (no back-to-back duplicate).
    const useMultiRound = maxQ >= 9 && pool.length >= 2;
    const selected: { item: VocabularyItem; roundIndex: number }[] = [];

    if (useMultiRound) {
      const batchSize = Math.max(4, Math.min(pool.length, Math.round(maxQ / 2.5)));
      const miniBatch = pool.slice(0, batchSize);
      // Order mini-batch by lowest streak / needs_review first so harder words get the extra 3rd rep
      const byNeed = [...miniBatch].sort((a, b) => {
        const pa = params.progressMap[a.id];
        const pb = params.progressMap[b.id];
        const fa = pa?.needs_review ? 1 : 0;
        const fb = pb?.needs_review ? 1 : 0;
        if (fa !== fb) return fb - fa;
        return (pa?.streak || 0) - (pb?.streak || 0);
      });

      let round = 0;
      while (selected.length < maxQ) {
        const source = round === 0 ? shuffle(miniBatch) : round === 1 ? shuffle(miniBatch) : byNeed;
        // Avoid immediate back-to-back repeat across round boundary
        if (
          selected.length > 0 &&
          source.length > 1 &&
          source[0]!.id === selected[selected.length - 1]!.item.id
        ) {
          source.push(source.shift()!);
        }
        for (const item of source) {
          if (selected.length >= maxQ) break;
          selected.push({ item, roundIndex: round });
        }
        round += 1;
      }
    } else {
      for (const item of shuffle(pool.slice(0, maxQ))) {
        selected.push({ item, roundIndex: 0 });
      }
    }

    const queue: PracticeSessionQueueEntry[] = [];
    const usedCounts: Partial<Record<PracticeMode, number>> = {};
    const lastModeByItem = new Map<string, PracticeMode>();
    let lastMode: PracticeMode | null = null;

    const customModes = params.customConfig?.modes;

    for (const { item, roundIndex } of selected) {
      const prevModeForItem = lastModeByItem.get(item.id) ?? lastMode;
      let mode: PracticeMode;
      if (customModes && customModes.length === 1) {
        mode = customModes[0]!;
      } else if (customModes && customModes.length > 1) {
        mode = this.selectAdaptiveMode(item, params.progressMap, prevModeForItem, usedCounts, {
          canSpeak: params.canSpeak,
          rng,
          allowedModes: customModes,
          roundIndex,
        });
      } else if (practiceMode !== 'adaptive' && practiceMode in MODES_META) {
        mode = practiceMode as PracticeMode;
      } else {
        mode = this.selectAdaptiveMode(item, params.progressMap, prevModeForItem, usedCounts, {
          canSpeak: params.canSpeak,
          rng,
          roundIndex,
        });
      }

      usedCounts[mode] = (usedCounts[mode] || 0) + 1;
      lastModeByItem.set(item.id, mode);
      lastMode = mode;
      queue.push({ itemId: item.id, mode });
    }

    return queue;
  },

  /**
   * Computes updated UserProgress and append-only PracticeLog.
   * EXACT v1 SRS interval & mastery formulas preserved verbatim.
   */
  applyAnswer(params: {
    previousProgress?: UserProgress;
    itemId: string;
    mode: PracticeMode;
    isCorrect: boolean;
    isTimeout: boolean;
    elapsedMs: number;
    sessionId?: string | null;
    deviceId: string;
    nowMs?: number;
  }): { progress: UserProgress; log: PracticeLog } {
    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const base = params.previousProgress
      ? {
          ...params.previousProgress,
          mode_stats: { ...(params.previousProgress.mode_stats || {}) },
        }
      : createEmptyProgress(params.itemId, nowIso);

    const prevModeStat = base.mode_stats[params.mode] || { correct: 0, wrong: 0, avg_time_ms: 0 };
    const ms = { ...prevModeStat };
    const prevModeTotal = (ms.correct || 0) + (ms.wrong || 0);
    ms.avg_time_ms = Math.round(
      ((ms.avg_time_ms || 0) * prevModeTotal + (params.elapsedMs || 0)) / (prevModeTotal + 1)
    );

    const wasKnown = base.status === 'known' || Boolean(base.had_known);

    if (params.isCorrect) {
      base.correct = (base.correct || 0) + 1;
      ms.correct = (ms.correct || 0) + 1;
      base.streak = (base.streak || 0) + 1;

      const total = base.correct + (base.wrong || 0);
      const acc = total > 0 ? base.correct / total : 1;
      const gain = base.streak >= 3 ? 20 : 18;
      base.mastery = Math.min(100, Math.round(Math.min(acc * 100, (base.mastery || 0) + gain)));

      if (base.streak >= 2) base.needs_review = false;

      let intervalMs = 10 * 60 * 1000;
      if (base.streak === 2) {
        intervalMs = 24 * 60 * 60 * 1000;
        base.status = 'learning';
      } else if (base.streak === 3) {
        intervalMs = 3 * 24 * 60 * 60 * 1000;
        base.status = 'known';
      } else if (base.streak === 4) {
        intervalMs = 7 * 24 * 60 * 60 * 1000;
        base.status = 'known';
      } else if (base.streak >= 5) {
        const days = Math.min(30, 14 + (base.streak - 5) * 5);
        intervalMs = days * 24 * 60 * 60 * 1000;
        base.status = 'known';
      } else {
        base.status = 'learning';
      }
      base.next_review = new Date(nowMs + intervalMs).toISOString();
    } else {
      base.wrong = (base.wrong || 0) + 1;
      ms.wrong = (ms.wrong || 0) + 1;
      base.streak = 0;
      base.needs_review = true;
      base.status = 'learning';
      base.mastery = Math.max(0, Math.round((base.mastery || 0) * 0.65));
      base.next_review = new Date(nowMs + 2 * 60 * 1000).toISOString();
      if (params.isTimeout) {
        base.timeout_count = (base.timeout_count || 0) + 1;
      }
    }

    base.had_known = wasKnown || base.status === 'known';
    base.mode_stats[params.mode] = ms;
    base.revision = (params.previousProgress?.revision || 0) + 1;
    base.updated_at = nowIso;

    const log: PracticeLog = {
      id: uid('log'),
      session_id: params.sessionId ?? null,
      item_id: params.itemId,
      mode: params.mode,
      is_correct: Boolean(params.isCorrect),
      is_timeout: Boolean(params.isTimeout),
      response_time_ms: Math.round(params.elapsedMs || 0),
      response_time: Math.round((params.elapsedMs || 0) / 100) / 10,
      answered_at: nowIso,
      device_id: params.deviceId,
    };

    return { progress: base, log };
  },
};
