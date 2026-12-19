export type TileSlot = {
  slotIndex: number;
  char: string; // expected character (for spacing/locked clues only — never rendered directly when unlocked)
  kind: 'letter' | 'separator' | 'locked';
  displayChar?: string; // populated only for 'separator' or 'locked'
};

export type BankTile = {
  id: string;
  char: string; // lowercase display letter
  isDistractor: boolean;
};

export interface LetterTilePuzzle {
  slots: TileSlot[];
  bank: BankTile[];
  editableSlotIndices: number[];
}

const DISTRACTOR_POOL = 'etaoinsrhldcumfpgwybvk';

/**
 * Deterministic PRNG (Mulberry32) seeded by question key so tiles
 * do not reshuffle on every React re-render.
 */
function seededRandom(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i += 1) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithRng<T>(arr: T[], rng: () => number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Builds a Duolingo-style letter tile puzzle for a practice word or phrase.
 * - Spaces, hyphens, and apostrophes stay fixed as separators.
 * - In `missing_letters` mode, already-revealed hint characters are locked in place
 *   so the learner only fills the hidden `_` slots.
 */
export function buildLetterTilePuzzle(params: {
  target: string;
  mode: string;
  seedKey: string;
  maxDistractors?: number;
}): LetterTilePuzzle {
  const raw = params.target.trim();
  const rng = seededRandom(params.seedKey);

  const slots: TileSlot[] = [];
  const neededChars: string[] = [];
  const editableSlotIndices: number[] = [];

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (ch === ' ' || ch === '-' || ch === "'" || ch === '’') {
      slots.push({
        slotIndex: i,
        char: ch,
        kind: 'separator',
        displayChar: ch === '’' ? "'" : ch,
      });
      continue;
    }

    // Mirror exact clue rules from QuestionGenerator.makeMissingLetters
    const isMissingLettersLocked =
      params.mode === 'missing_letters' &&
      (i === 0 || i === raw.length - 1 || i % 2 === 0);

    if (isMissingLettersLocked) {
      slots.push({
        slotIndex: i,
        char: ch.toLowerCase(),
        kind: 'locked',
        displayChar: ch.toLowerCase(),
      });
      continue;
    }

    slots.push({
      slotIndex: i,
      char: ch.toLowerCase(),
      kind: 'letter',
    });
    neededChars.push(ch.toLowerCase());
    editableSlotIndices.push(i);
  }

  // Add a compact set of plausible English letter distractors (3–5 depending on editable length)
  const desiredDistractors =
    params.maxDistractors !== undefined
      ? params.maxDistractors
      : neededChars.length <= 3
        ? 3
        : neededChars.length <= 7
          ? 4
          : 5;

  const distractors: string[] = [];
  const poolArr = shuffleWithRng(DISTRACTOR_POOL.split(''), rng);
  for (const ch of poolArr) {
    if (distractors.length >= desiredDistractors) break;
    // Keep bank varied without piling excessive duplicates of one letter
    const existingCount = neededChars.filter((n) => n === ch).length;
    if (existingCount <= 1) {
      distractors.push(ch);
    }
  }

  const allBankTiles: BankTile[] = [
    ...neededChars.map((ch, idx) => ({
      id: `req_${idx}_${ch}`,
      char: ch,
      isDistractor: false,
    })),
    ...distractors.map((ch, idx) => ({
      id: `dist_${idx}_${ch}`,
      char: ch,
      isDistractor: true,
    })),
  ];

  return {
    slots,
    bank: shuffleWithRng(allBankTiles, rng),
    editableSlotIndices,
  };
}

/**
 * Reconstructs the full answer string from slot assignments (mapping tile ID -> BankTile).
 */
export function assembleTileAnswer(
  puzzle: LetterTilePuzzle,
  filledBySlot: Record<number, string>,
  bankById: Map<string, BankTile>
): string {
  return puzzle.slots
    .map((slot) => {
      if (slot.kind === 'separator') return slot.displayChar || slot.char;
      if (slot.kind === 'locked') return slot.displayChar || slot.char;
      const tileId = filledBySlot[slot.slotIndex];
      return tileId ? bankById.get(tileId)?.char || '' : '';
    })
    .join('');
}

/**
 * Groups slots into word chunks separated by spaces so long phrases wrap
 * cleanly between words on narrow mobile screens instead of splitting mid-word.
 */
export function groupSlotsByWord(slots: TileSlot[]): { slots: TileSlot[]; trailingSpace: boolean }[] {
  const groups: { slots: TileSlot[]; trailingSpace: boolean }[] = [];
  let current: TileSlot[] = [];

  for (const slot of slots) {
    if (slot.kind === 'separator' && slot.displayChar === ' ') {
      if (current.length > 0) {
        groups.push({ slots: current, trailingSpace: true });
        current = [];
      }
      continue;
    }
    current.push(slot);
  }
  if (current.length > 0) {
    groups.push({ slots: current, trailingSpace: false });
  }
  return groups;
}
