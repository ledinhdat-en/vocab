import { describe, expect, it } from 'vitest';
import {
  assembleTileAnswer,
  buildLetterTilePuzzle,
  groupSlotsByWord,
  type BankTile,
} from '@/features/practice/letterTiles';

describe('letterTiles engine', () => {
  it('builds deterministic single-word puzzles with distractors and duplicate letter safety', () => {
    const p1 = buildLetterTilePuzzle({
      target: 'ubiquitous',
      mode: 'active_recall',
      seedKey: 'sess1::ubiquitous::active_recall',
    });
    const p2 = buildLetterTilePuzzle({
      target: 'ubiquitous',
      mode: 'active_recall',
      seedKey: 'sess1::ubiquitous::active_recall',
    });

    // Deterministic order across renders
    expect(p1.bank.map((t) => t.id)).toEqual(p2.bank.map((t) => t.id));
    expect(p1.editableSlotIndices).toHaveLength(10);
    // Contains all three 'u' tiles uniquely
    const uTiles = p1.bank.filter((t) => !t.isDistractor && t.char === 'u');
    expect(uTiles).toHaveLength(3);
    expect(new Set(uTiles.map((t) => t.id)).size).toBe(3);
    // Has distractors (5 for 10-letter word)
    expect(p1.bank.filter((t) => t.isDistractor)).toHaveLength(5);
  });

  it('keeps spaces and hyphens fixed as separators for phrases', () => {
    const p = buildLetterTilePuzzle({
      target: 'bear the brunt of',
      mode: 'listening',
      seedKey: 'phrase_test',
    });
    const groups = groupSlotsByWord(p.slots);
    expect(groups).toHaveLength(4);
    expect(groups.map((g) => g.slots.length)).toEqual([4, 3, 5, 2]);
    // Spaces should NOT be editable slots
    expect(p.editableSlotIndices).toHaveLength(14);
  });

  it('locks revealed clue letters in missing_letters mode and reassembles cleanly', () => {
    const p = buildLetterTilePuzzle({
      target: 'mitigate',
      mode: 'missing_letters',
      seedKey: 'ml_test',
    });

    const lockedSlots = p.slots.filter((s) => s.kind === 'locked');
    expect(lockedSlots.length).toBeGreaterThan(0);
    // First and last characters always locked
    expect(p.slots[0]!.kind).toBe('locked');
    expect(p.slots[p.slots.length - 1]!.kind).toBe('locked');

    // Match each editable slot to an unused required bank tile with the same character
    const bankById = new Map<string, BankTile>(p.bank.map((t) => [t.id, t]));
    const remaining = p.bank.filter((t) => !t.isDistractor);
    const filled: Record<number, string> = {};
    for (const slotIdx of p.editableSlotIndices) {
      const targetChar = p.slots.find((s) => s.slotIndex === slotIdx)!.char;
      const matchIdx = remaining.findIndex((t) => t.char === targetChar);
      expect(matchIdx).toBeGreaterThanOrEqual(0);
      const [picked] = remaining.splice(matchIdx, 1);
      filled[slotIdx] = picked!.id;
    }
    expect(remaining).toHaveLength(0);
    expect(assembleTileAnswer(p, filled, bankById)).toBe('mitigate');
  });
});
