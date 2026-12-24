import { describe, expect, it } from 'vitest';
import { STARTER_ITEMS } from '@/core/data/starter-pack';
import { LearningEngine, createEmptyProgress } from '@/features/practice/LearningEngine';
import type { UserProgress } from '@/core/domain/progress';

describe('LearningEngine regression (exact v1 SRS formulas)', () => {
  const baseNow = new Date('2026-12-19T10:00:00.000Z').getTime();

  it('progresses intervals identically across streaks 1 through 6', () => {
    const step = (prev: UserProgress | undefined, isCorrect: boolean, nowMs = baseNow) =>
      LearningEngine.applyAnswer({
        previousProgress: prev,
        itemId: 'mitigate',
        mode: 'multiple_choice',
        isCorrect,
        isTimeout: false,
        elapsedMs: 2500,
        deviceId: 'test-device',
        nowMs,
      }).progress;

    const p1 = step(undefined, true);
    expect(p1.streak).toBe(1);
    expect(p1.status).toBe('learning');
    expect(p1.mastery).toBe(18);
    expect(new Date(p1.next_review).getTime() - baseNow).toBe(10 * 60 * 1000);

    const p2 = step(p1, true);
    expect(p2.streak).toBe(2);
    expect(p2.status).toBe('learning');
    expect(p2.mastery).toBe(36);
    expect(new Date(p2.next_review).getTime() - baseNow).toBe(24 * 60 * 60 * 1000);

    const p3 = step(p2, true);
    expect(p3.streak).toBe(3);
    expect(p3.status).toBe('known');
    expect(p3.mastery).toBe(56);
    expect(new Date(p3.next_review).getTime() - baseNow).toBe(3 * 24 * 60 * 60 * 1000);

    const p4 = step(p3, true);
    expect(p4.streak).toBe(4);
    expect(p4.status).toBe('known');
    expect(p4.mastery).toBe(76);
    expect(new Date(p4.next_review).getTime() - baseNow).toBe(7 * 24 * 60 * 60 * 1000);

    const p5 = step(p4, true);
    expect(p5.streak).toBe(5);
    expect(p5.status).toBe('known');
    expect(p5.mastery).toBe(96);
    expect(new Date(p5.next_review).getTime() - baseNow).toBe(14 * 24 * 60 * 60 * 1000);

    const p6 = step(p5, true);
    expect(p6.streak).toBe(6);
    expect(p6.mastery).toBe(100);
    expect(new Date(p6.next_review).getTime() - baseNow).toBe(19 * 24 * 60 * 60 * 1000);

    // Wrong answer resets streak, sets needs_review, mastery * 0.65, 2 min interval, marks lapsed
    const pFail = step(p6, false);
    expect(pFail.streak).toBe(0);
    expect(pFail.status).toBe('learning');
    expect(pFail.needs_review).toBe(true);
    expect(pFail.had_known).toBe(true);
    expect(pFail.mastery).toBe(65);
    expect(new Date(pFail.next_review).getTime() - baseNow).toBe(2 * 60 * 1000);
  });

  it('detects weak words and lapsed words accurately', () => {
    const mitigate = STARTER_ITEMS[0]!;
    const prog = createEmptyProgress(mitigate.id);
    prog.correct = 1;
    prog.wrong = 2;
    prog.needs_review = true;
    prog.had_known = true;
    prog.mode_stats = { active_recall: { correct: 0, wrong: 2, avg_time_ms: 4000 } };

    const weak = LearningEngine.getWeakWords(STARTER_ITEMS, { [mitigate.id]: prog });
    expect(weak.length).toBe(1);
    expect(weak[0]!.item_id).toBe(mitigate.id);
    expect(weak[0]!.accuracy).toBe(33);
    expect(weak[0]!.isLapsed).toBe(true);
    expect(weak[0]!.reason).toContain('quên lại');
  });

  it('computes eligible modes accurately for complete vs minimal word', () => {
    const full = STARTER_ITEMS[0]!;
    const modes = LearningEngine.getEligibleModes(full, { canSpeak: true });
    expect(modes).toEqual([
      'multiple_choice',
      'active_recall',
      'listening',
      'missing_letters',
      'context',
      'collocation',
    ]);

    const minimal = {
      ...full,
      meanings_vi: [],
      examples: [],
      collocations: [],
      term: 'go',
    };
    expect(LearningEngine.getEligibleModes(minimal, { canSpeak: false })).toEqual(['multiple_choice']);
  });

  it('always assigns multiple_choice to new / never-studied words in adaptive selection', () => {
    const newItem = STARTER_ITEMS[0]!;
    const queue = LearningEngine.buildSessionQueue({
      items: STARTER_ITEMS.slice(0, 4),
      progressMap: {},
      limit: 4,
      canSpeak: true,
      rng: () => 0.1,
    });
    expect(queue).toHaveLength(4);
    expect(queue.every((entry) => entry.mode === 'multiple_choice')).toBe(true);

    // Even if previous question was multiple_choice, another new word still gets multiple_choice
    expect(
      LearningEngine.selectAdaptiveMode(newItem, {}, 'multiple_choice', { multiple_choice: 5 }, { canSpeak: true })
    ).toBe('multiple_choice');

    // Explicit custom filter excluding multiple_choice is still respected
    expect(
      LearningEngine.selectAdaptiveMode(newItem, {}, null, {}, { canSpeak: true, allowedModes: ['listening', 'active_recall'] })
    ).not.toBe('multiple_choice');
  });

  it('caps new words via Active Learning Window so 2,000-word libraries repeat active words first', () => {
    const base = STARTER_ITEMS[0]!;
    const manyItems = Array.from({ length: 200 }, (_, i) => ({
      ...base,
      id: `w_${i}`,
      term: `word_${i}`,
      normalized_term: `word_${i}`,
      difficulty: (i % 5) + 1,
    }));

    const progressMap: Record<string, UserProgress> = {};
    // 25 words currently in `learning` (not yet due for 10 min), 175 words `new`
    for (let i = 0; i < 25; i++) {
      const p = createEmptyProgress(`w_${i}`, new Date(baseNow).toISOString());
      p.status = 'learning';
      p.streak = 1;
      p.correct = 1;
      p.next_review = new Date(baseNow + 10 * 60 * 1000).toISOString();
      progressMap[`w_${i}`] = p;
    }

    const stats = LearningEngine.getLearningPoolStats(manyItems, progressMap, 25, baseNow);
    expect(stats.activeLearningCount).toBe(25);
    expect(stats.openNewSlots).toBe(0);
    expect(stats.newBacklogCount).toBe(175);

    const queue = LearningEngine.buildSessionQueue({
      items: manyItems,
      progressMap,
      limit: 15,
      activeLearningCap: 25,
      nowMs: baseNow,
      canSpeak: true,
      rng: () => 0.5,
    });
    expect(queue).toHaveLength(15);
    // Zero brand-new words leak into the session while the 25-word active pool is full!
    const activeIds = new Set(Array.from({ length: 25 }, (_, i) => `w_${i}`));
    expect(queue.every((q) => activeIds.has(q.itemId))).toBe(true);

    // Once 5 words graduate to `known`, 5 new slots immediately open
    for (let i = 0; i < 5; i++) {
      progressMap[`w_${i}`]!.status = 'known';
      progressMap[`w_${i}`]!.streak = 3;
      progressMap[`w_${i}`]!.next_review = new Date(baseNow + 3 * 24 * 60 * 60 * 1000).toISOString();
    }
    const statsAfter = LearningEngine.getLearningPoolStats(manyItems, progressMap, 25, baseNow);
    expect(statsAfter.activeLearningCount).toBe(20);
    expect(statsAfter.openNewSlots).toBe(5);
    expect(statsAfter.knownCount).toBe(5);

    const queueAfter = LearningEngine.buildSessionQueue({
      items: manyItems,
      progressMap,
      limit: 15,
      activeLearningCap: 25,
      nowMs: baseNow,
      canSpeak: true,
      rng: () => 0.5,
    });
    const uniqueNewIds = new Set(queueAfter.filter((q) => !progressMap[q.itemId]).map((q) => q.itemId));
    expect(uniqueNewIds.size).toBeGreaterThan(0);
    expect(uniqueNewIds.size).toBeLessThanOrEqual(5);

    // Multi-round in-session drill: a 15-question session repeats a tight mini-batch of 6 words 2–3x
    const uniqueInSession = new Set(queue.map((q) => q.itemId));
    expect(uniqueInSession.size).toBe(6);
    for (let i = 1; i < queue.length; i++) {
      expect(queue[i]!.itemId).not.toBe(queue[i - 1]!.itemId);
    }
  });

  it('locks onto a stable Focus Cohort when hundreds of legacy learning words are already overdue', () => {
    const base = STARTER_ITEMS[0]!;
    const items = Array.from({ length: 300 }, (_, i) => ({
      ...base,
      id: `l_${String(i).padStart(3, '0')}`,
      term: `term_${i}`,
      normalized_term: `term_${i}`,
    }));

    const progressMap: Record<string, UserProgress> = {};
    // 300 overdue `learning` words from past sessions (mix of streak 0, 1, 2)
    for (let i = 0; i < 300; i++) {
      const p = createEmptyProgress(items[i]!.id, new Date(baseNow - (300 - i) * 3600_000).toISOString());
      p.status = 'learning';
      p.streak = i < 40 ? 2 : i < 200 ? 1 : 0;
      p.correct = p.streak;
      p.next_review = new Date(baseNow - (300 - i) * 60_000).toISOString();
      p.updated_at = new Date(baseNow - 48 * 3600_000 - i * 1000).toISOString();
      progressMap[items[i]!.id] = p;
    }

    // Session 1 with cap=15, limit=15 repeats a tight 6-word mini-batch across 2–3 rounds
    const s1 = LearningEngine.buildSessionQueue({
      items,
      progressMap,
      limit: 15,
      activeLearningCap: 15,
      nowMs: baseNow,
      canSpeak: true,
      rng: () => 0.5,
    });
    expect(s1).toHaveLength(15);
    const s1Ids = new Set(s1.map((q) => q.itemId));
    expect(s1Ids.size).toBe(6);

    // Simulate user finishing Session 1 (keeping those 6 words in `learning` with updated_at = now)
    const afterNow = baseNow + 60_000;
    for (const id of s1Ids) {
      const prev = progressMap[id]!;
      progressMap[id] = {
        ...prev,
        streak: 2,
        needs_review: false,
        next_review: new Date(afterNow + 10 * 60_000).toISOString(),
        updated_at: new Date(afterNow).toISOString(),
      };
    }

    // Session 2 immediately after stays 100% inside the locked 15-word Focus Cohort (l_000..l_014),
    // never drifting into the other 285 overdue words!
    const s2 = LearningEngine.buildSessionQueue({
      items,
      progressMap,
      limit: 15,
      activeLearningCap: 15,
      nowMs: afterNow + 10_000,
      canSpeak: true,
      rng: () => 0.5,
    });
    expect(s2).toHaveLength(15);
    const s2Ids = new Set(s2.map((q) => q.itemId));
    expect(s2Ids.size).toBe(6);
    const lockedCohortIds = new Set(items.slice(0, 15).map((i) => i.id));
    expect(s2.every((q) => lockedCohortIds.has(q.itemId))).toBe(true);
  });
});
