import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Delete, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useI18n } from '@/core/i18n/useI18n';
import {
  assembleTileAnswer,
  buildLetterTilePuzzle,
  groupSlotsByWord,
  type BankTile,
} from './letterTiles';

type FlightDirection = 'to-slot' | 'to-bank';

interface PendingFlight {
  id: string;
  direction: FlightDirection;
  char: string;
  tileId: string;
  slotIndex: number;
  fromRect: DOMRect;
  delay: number;
}

interface ActiveFlight extends PendingFlight {
  toRect: DOMRect;
}

interface ThemeColors {
  primary: string;
  primaryFg: string;
  surface: string;
  border: string;
  textPrimary: string;
}

const FLIGHT_DURATION_TO_SLOT = 220;
const FLIGHT_DURATION_TO_BANK = 190;
const FLIGHT_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function readThemeColors(): ThemeColors {
  if (typeof window === 'undefined') {
    return {
      primary: '#5758D6',
      primaryFg: '#FFFFFF',
      surface: '#FFFFFF',
      border: '#E5E7EF',
      textPrimary: '#171B2D',
    };
  }
  const styles = getComputedStyle(document.documentElement);
  return {
    primary: styles.getPropertyValue('--color-primary').trim() || '#5758D6',
    primaryFg: styles.getPropertyValue('--color-primary-foreground').trim() || '#FFFFFF',
    surface: styles.getPropertyValue('--color-surface').trim() || '#FFFFFF',
    border: styles.getPropertyValue('--color-border').trim() || '#E5E7EF',
    textPrimary: styles.getPropertyValue('--color-text-primary').trim() || '#171B2D',
  };
}

function triggerPop(el: HTMLElement | undefined | null): void {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove('animate-tile-pop');
  void el.offsetWidth;
  el.classList.add('animate-tile-pop');
}

function FlyingTile({
  flight,
  onRegisterEl,
  onRegisterAnim,
  onComplete,
}: {
  flight: ActiveFlight;
  onRegisterEl: (id: string, el: HTMLDivElement | null) => void;
  onRegisterAnim: (id: string, anim: Animation | null) => void;
  onComplete: (flight: ActiveFlight) => void;
}) {
  const localRef = useRef<HTMLDivElement | null>(null);
  const completedRef = useRef(false);

  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      localRef.current = node;
      onRegisterEl(flight.id, node);
    },
    [flight.id, onRegisterEl]
  );

  useLayoutEffect(() => {
    const el = localRef.current;
    if (!el || typeof el.animate !== 'function') {
      if (!completedRef.current) {
        completedRef.current = true;
        onComplete(flight);
      }
      return;
    }

    const fromCenterX = flight.fromRect.left + flight.fromRect.width / 2;
    const fromCenterY = flight.fromRect.top + flight.fromRect.height / 2;
    const toCenterX = flight.toRect.left + flight.toRect.width / 2;
    const toCenterY = flight.toRect.top + flight.toRect.height / 2;

    const dx = toCenterX - fromCenterX;
    const dy = toCenterY - fromCenterY;
    const endScale = Math.max(
      0.7,
      Math.min(1.35, flight.toRect.height / Math.max(flight.fromRect.height, 1))
    );
    const midScale = (1 + endScale) / 2 + 0.08;
    const duration =
      flight.direction === 'to-slot' ? FLIGHT_DURATION_TO_SLOT : FLIGHT_DURATION_TO_BANK;
    const colors = readThemeColors();

    const fromStyle =
      flight.direction === 'to-slot'
        ? {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            color: colors.textPrimary,
          }
        : {
            backgroundColor: colors.primary,
            borderColor: colors.primary,
            color: colors.primaryFg,
          };

    const toStyle =
      flight.direction === 'to-slot'
        ? {
            backgroundColor: colors.primary,
            borderColor: colors.primary,
            color: colors.primaryFg,
          }
        : {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            color: colors.textPrimary,
          };

    const finish = () => {
      if (completedRef.current) return;
      completedRef.current = true;
      onRegisterAnim(flight.id, null);
      onComplete(flight);
    };

    const anim = el.animate(
      [
        {
          transform: 'translate3d(0px, 0px, 0px) scale(1)',
          ...fromStyle,
          offset: 0,
        },
        {
          transform: `translate3d(${(dx * 0.48).toFixed(1)}px, ${(dy * 0.48 - 10).toFixed(1)}px, 0px) scale(${midScale.toFixed(3)})`,
          offset: 0.46,
        },
        {
          transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0px) scale(${endScale.toFixed(3)})`,
          ...toStyle,
          offset: 1,
        },
      ],
      {
        duration,
        delay: flight.delay,
        easing: FLIGHT_EASING,
        fill: 'both',
      }
    );

    onRegisterAnim(flight.id, anim);
    anim.onfinish = finish;
    anim.oncancel = () => {
      onRegisterAnim(flight.id, null);
    };

    const safetyTimer = window.setTimeout(finish, duration + flight.delay + 90);
    return () => {
      window.clearTimeout(safetyTimer);
      onRegisterAnim(flight.id, null);
    };
    // Intentionally keyed once per unique flight instance
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flight.id]);

  return (
    <div
      ref={setRef}
      aria-hidden="true"
      style={{
        position: 'fixed',
        left: `${flight.fromRect.left}px`,
        top: `${flight.fromRect.top}px`,
        width: `${flight.fromRect.width}px`,
        height: `${flight.fromRect.height}px`,
        willChange: 'transform',
        zIndex: 60,
        pointerEvents: 'none',
      }}
      className={`rounded-[11px] border-2 font-mono text-base font-semibold inline-flex items-center justify-center shadow-lg ${
        flight.direction === 'to-slot'
          ? 'bg-surface border-border text-text-primary'
          : 'bg-primary border-primary text-primary-foreground'
      }`}
    >
      {flight.char}
    </div>
  );
}

export function LetterTileInput({
  target,
  mode,
  seedKey,
  disabled,
  feedbackStatus,
  onChangeAnswer,
}: {
  target: string;
  mode: string;
  seedKey: string;
  disabled: boolean;
  feedbackStatus: 'correct' | 'wrong' | null;
  onChangeAnswer: (assembled: string, isComplete: boolean) => void;
}) {
  const { t } = useI18n();

  const puzzle = useMemo(
    () => buildLetterTilePuzzle({ target, mode, seedKey }),
    [target, mode, seedKey]
  );

  const bankById = useMemo(() => {
    const map = new Map<string, BankTile>();
    for (const tile of puzzle.bank) map.set(tile.id, tile);
    return map;
  }, [puzzle.bank]);

  const wordGroups = useMemo(() => groupSlotsByWord(puzzle.slots), [puzzle.slots]);

  // slotIndex -> tileId
  const [filledBySlot, setFilledBySlot] = useState<Record<number, string>>({});
  // Order of placed slots for natural Backspace behavior
  const [history, setHistory] = useState<number[]>([]);

  // Flying tile animation state & refs
  const [activeFlights, setActiveFlights] = useState<ActiveFlight[]>([]);
  const [incomingSlots, setIncomingSlots] = useState<Set<number>>(() => new Set());
  const [returningBankIds, setReturningBankIds] = useState<Set<string>>(() => new Set());

  const bankRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const slotRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const flightElRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const activeAnimsRef = useRef<Map<string, Animation>>(new Map());
  const activeFlightsRef = useRef<ActiveFlight[]>([]);
  const pendingFlightsRef = useRef<PendingFlight[]>([]);
  const flightSeqRef = useRef(0);

  activeFlightsRef.current = activeFlights;

  const registerFlightEl = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) flightElRefs.current.set(id, el);
    else flightElRefs.current.delete(id);
  }, []);

  const registerFlightAnim = useCallback((id: string, anim: Animation | null) => {
    if (anim) activeAnimsRef.current.set(id, anim);
    else activeAnimsRef.current.delete(id);
  }, []);

  const cancelAllFlights = useCallback(() => {
    for (const anim of activeAnimsRef.current.values()) {
      try {
        anim.cancel();
      } catch {
        // Ignore cancelled animations
      }
    }
    activeAnimsRef.current.clear();
    flightElRefs.current.clear();
    pendingFlightsRef.current = [];
    setActiveFlights([]);
    setIncomingSlots(new Set());
    setReturningBankIds(new Set());
  }, []);

  const interruptFlight = useCallback(
    (predicate: (f: ActiveFlight) => boolean): DOMRect | null => {
      const match = activeFlightsRef.current.find(predicate);
      if (!match) return null;
      const liveRect = flightElRefs.current.get(match.id)?.getBoundingClientRect() || null;
      const anim = activeAnimsRef.current.get(match.id);
      if (anim) {
        try {
          anim.cancel();
        } catch {
          // Ignore cancelled animations
        }
        activeAnimsRef.current.delete(match.id);
      }
      flightElRefs.current.delete(match.id);
      setActiveFlights((prev) => prev.filter((f) => f.id !== match.id));
      if (match.direction === 'to-slot') {
        setIncomingSlots((prev) => {
          if (!prev.has(match.slotIndex)) return prev;
          const next = new Set(prev);
          next.delete(match.slotIndex);
          return next;
        });
      } else {
        setReturningBankIds((prev) => {
          if (!prev.has(match.tileId)) return prev;
          const next = new Set(prev);
          next.delete(match.tileId);
          return next;
        });
      }
      return liveRect;
    },
    []
  );

  const handleFlightComplete = useCallback((flight: ActiveFlight) => {
    setActiveFlights((prev) => prev.filter((f) => f.id !== flight.id));
    if (flight.direction === 'to-slot') {
      setIncomingSlots((prev) => {
        if (!prev.has(flight.slotIndex)) return prev;
        const next = new Set(prev);
        next.delete(flight.slotIndex);
        return next;
      });
      triggerPop(slotRefs.current.get(flight.slotIndex));
    } else {
      setReturningBankIds((prev) => {
        if (!prev.has(flight.tileId)) return prev;
        const next = new Set(prev);
        next.delete(flight.tileId);
        return next;
      });
      triggerPop(bankRefs.current.get(flight.tileId));
    }
  }, []);

  // Measure target rects after React commits layout, before browser paints
  useLayoutEffect(() => {
    const pending = pendingFlightsRef.current;
    if (pending.length === 0) return;
    pendingFlightsRef.current = [];

    const launched: ActiveFlight[] = [];
    const cancelSlots: number[] = [];
    const cancelBankIds: string[] = [];

    for (const item of pending) {
      const targetEl =
        item.direction === 'to-slot'
          ? slotRefs.current.get(item.slotIndex)
          : bankRefs.current.get(item.tileId);
      const toRect = targetEl?.getBoundingClientRect();
      if (toRect && toRect.width > 0 && toRect.height > 0) {
        launched.push({ ...item, toRect });
      } else if (item.direction === 'to-slot') {
        cancelSlots.push(item.slotIndex);
      } else {
        cancelBankIds.push(item.tileId);
      }
    }

    if (launched.length > 0) {
      setActiveFlights((prev) => [...prev, ...launched]);
    }
    if (cancelSlots.length > 0) {
      setIncomingSlots((prev) => {
        const next = new Set(prev);
        for (const s of cancelSlots) next.delete(s);
        return next;
      });
    }
    if (cancelBankIds.length > 0) {
      setReturningBankIds((prev) => {
        const next = new Set(prev);
        for (const id of cancelBankIds) next.delete(id);
        return next;
      });
    }
  }, [filledBySlot]);

  // Reset cleanly when moving to a new question
  useEffect(() => {
    cancelAllFlights();
    setFilledBySlot({});
    setHistory([]);
    const initial = assembleTileAnswer(puzzle, {}, bankById);
    onChangeAnswer(initial, puzzle.editableSlotIndices.length === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedKey, target, mode]);

  // Reveal all tiles cleanly when entering feedback phase (disabled = true)
  useEffect(() => {
    if (disabled) cancelAllFlights();
  }, [disabled, cancelAllFlights]);

  // Cancel active animations on unmount
  useEffect(() => {
    return () => {
      for (const anim of activeAnimsRef.current.values()) {
        try {
          anim.cancel();
        } catch {
          // Ignore cancelled animations
        }
      }
      activeAnimsRef.current.clear();
    };
  }, []);

  const usedTileIds = useMemo(() => new Set(Object.values(filledBySlot)), [filledBySlot]);

  const emitChange = (nextFilled: Record<number, string>) => {
    const assembled = assembleTileAnswer(puzzle, nextFilled, bankById);
    const complete = puzzle.editableSlotIndices.every((idx) => Boolean(nextFilled[idx]));
    onChangeAnswer(assembled, complete);
  };

  const queueToSlot = (tileId: string, slotIndex: number) => {
    if (prefersReducedMotion()) return;
    const interruptedRect = interruptFlight(
      (f) => f.direction === 'to-bank' && f.tileId === tileId
    );
    const fromRect = interruptedRect || bankRefs.current.get(tileId)?.getBoundingClientRect();
    const char = bankById.get(tileId)?.char;
    if (!fromRect || !char) return;

    flightSeqRef.current += 1;
    pendingFlightsRef.current.push({
      id: `fl_${flightSeqRef.current}`,
      direction: 'to-slot',
      char,
      tileId,
      slotIndex,
      fromRect,
      delay: 0,
    });
    setIncomingSlots((prev) => {
      const next = new Set(prev);
      next.add(slotIndex);
      return next;
    });
  };

  const queueToBank = (slotIndex: number, tileId: string, delay = 0) => {
    if (prefersReducedMotion()) return;
    const interruptedRect = interruptFlight(
      (f) => f.direction === 'to-slot' && f.slotIndex === slotIndex
    );
    const fromRect = interruptedRect || slotRefs.current.get(slotIndex)?.getBoundingClientRect();
    const char = bankById.get(tileId)?.char;
    if (!fromRect || !char) return;

    flightSeqRef.current += 1;
    pendingFlightsRef.current.push({
      id: `fl_${flightSeqRef.current}`,
      direction: 'to-bank',
      char,
      tileId,
      slotIndex,
      fromRect,
      delay,
    });
    setReturningBankIds((prev) => {
      const next = new Set(prev);
      next.add(tileId);
      return next;
    });
  };

  const handlePickTile = (tileId: string) => {
    if (disabled || usedTileIds.has(tileId)) return;
    const nextSlot = puzzle.editableSlotIndices.find((idx) => !filledBySlot[idx]);
    if (nextSlot === undefined) return;
    queueToSlot(tileId, nextSlot);
    const nextFilled = { ...filledBySlot, [nextSlot]: tileId };
    setFilledBySlot(nextFilled);
    setHistory((prev) => [...prev, nextSlot]);
    emitChange(nextFilled);
  };

  const handleRemoveSlot = (slotIndex: number) => {
    const tileId = filledBySlot[slotIndex];
    if (disabled || !tileId) return;
    queueToBank(slotIndex, tileId, 0);
    const nextFilled = { ...filledBySlot };
    delete nextFilled[slotIndex];
    setFilledBySlot(nextFilled);
    setHistory((prev) => prev.filter((s) => s !== slotIndex));
    emitChange(nextFilled);
  };

  const handleBackspace = () => {
    if (disabled || history.length === 0) return;
    const lastSlot = history[history.length - 1]!;
    const tileId = filledBySlot[lastSlot];
    if (tileId) queueToBank(lastSlot, tileId, 0);
    const nextFilled = { ...filledBySlot };
    delete nextFilled[lastSlot];
    setFilledBySlot(nextFilled);
    setHistory((prev) => prev.slice(0, -1));
    emitChange(nextFilled);
  };

  const handleClear = () => {
    if (disabled || history.length === 0) return;
    // Cascade letters smoothly back down into the bank
    const reversed = [...history].reverse();
    reversed.forEach((slotIdx, i) => {
      const tileId = filledBySlot[slotIdx];
      if (tileId) {
        queueToBank(slotIdx, tileId, Math.min(i * 18, 108));
      }
    });
    setFilledBySlot({});
    setHistory([]);
    emitChange({});
  };

  const nextEmptySlot = puzzle.editableSlotIndices.find((idx) => !filledBySlot[idx]);

  const containerBorder =
    feedbackStatus === 'correct'
      ? 'border-success bg-success-soft'
      : feedbackStatus === 'wrong'
        ? 'border-danger bg-danger-soft'
        : 'border-border bg-surface';

  return (
    <div className="space-y-4">
      {/* Answer Slots Tray */}
      <div className={`rounded-card border p-3.5 sm:p-4 transition-ui ${containerBorder}`}>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2.5 min-h-[52px]">
          {wordGroups.map((group, gIdx) => (
            <div key={gIdx} className="inline-flex flex-wrap items-center justify-center gap-1.5">
              {group.slots.map((slot) => {
                if (slot.kind === 'separator') {
                  return (
                    <span
                      key={slot.slotIndex}
                      className="text-lg font-mono font-semibold text-text-secondary px-0.5 select-none"
                    >
                      {slot.displayChar}
                    </span>
                  );
                }

                if (slot.kind === 'locked') {
                  return (
                    <span
                      key={slot.slotIndex}
                      className="min-w-[30px] h-[40px] px-1.5 rounded-[9px] bg-surface-secondary border border-border text-text-secondary font-mono font-semibold text-base inline-flex items-center justify-center select-none"
                    >
                      {slot.displayChar}
                    </span>
                  );
                }

                const tileId = filledBySlot[slot.slotIndex];
                const char = tileId ? bankById.get(tileId)?.char : '';
                const isIncoming = incomingSlots.has(slot.slotIndex);
                const showFilled = Boolean(tileId) && !isIncoming;
                const isNext = !disabled && slot.slotIndex === nextEmptySlot;

                return (
                  <button
                    key={slot.slotIndex}
                    ref={(el) => {
                      if (el) slotRefs.current.set(slot.slotIndex, el);
                      else slotRefs.current.delete(slot.slotIndex);
                    }}
                    type="button"
                    disabled={disabled || !tileId}
                    onClick={() => handleRemoveSlot(slot.slotIndex)}
                    aria-label={char || 'Empty letter slot'}
                    className={`min-w-[34px] h-[42px] px-1.5 rounded-[10px] font-mono font-semibold text-base inline-flex items-center justify-center border-2 active:scale-95 ${
                      showFilled
                        ? feedbackStatus === 'correct'
                          ? 'bg-success text-white border-success transition-ui'
                          : feedbackStatus === 'wrong'
                            ? 'bg-danger text-white border-danger transition-ui'
                            : 'bg-primary text-primary-foreground border-primary shadow-subtle'
                        : isNext
                          ? 'bg-primary-soft/60 border-primary/70 border-dashed text-transparent transition-ui'
                          : 'bg-surface-secondary/70 border-border border-dashed text-transparent transition-ui'
                    }`}
                  >
                    {char || '_'}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {/* Compact tray actions (Backspace / Clear) */}
        {!disabled ? (
          <div className="flex items-center justify-between pt-3 mt-3 border-t border-border/70">
            <span className="text-[11px] text-text-secondary">{t.practice.tapLettersHint}</span>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="ghost"
                disabled={history.length === 0}
                onClick={handleClear}
                aria-label={t.practice.clearTiles}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t.practice.clearTiles}</span>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={history.length === 0}
                onClick={handleBackspace}
                aria-label={t.practice.backspace}
              >
                <Delete className="w-3.5 h-3.5" />
                <span>{t.practice.backspace}</span>
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Duolingo-style Letter Tile Bank (used tiles keep ghost slots so layout never jumps) */}
      {!disabled ? (
        <div
          className="flex flex-wrap items-center justify-center gap-2 pt-1 select-none"
          role="group"
          aria-label={t.practice.tapLettersHint}
        >
          {puzzle.bank.map((tile) => {
            const used = usedTileIds.has(tile.id);
            const showGhost = used || returningBankIds.has(tile.id);
            return (
              <button
                key={tile.id}
                ref={(el) => {
                  if (el) bankRefs.current.set(tile.id, el);
                  else bankRefs.current.delete(tile.id);
                }}
                type="button"
                disabled={used || nextEmptySlot === undefined}
                onClick={() => handlePickTile(tile.id)}
                className={`min-w-[44px] h-[46px] px-3 rounded-[12px] font-mono text-base font-semibold border ${
                  showGhost
                    ? 'bg-surface-secondary/50 border-border/60 text-transparent shadow-none'
                    : 'bg-surface border-border border-b-[3px] text-text-primary shadow-subtle hover:border-primary/60 active:translate-y-[2px] active:border-b active:scale-[0.97] transition-ui'
                } ${used ? 'pointer-events-none' : ''}`}
              >
                {tile.char}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Viewport-relative flying tile clones */}
      {typeof document !== 'undefined' && activeFlights.length > 0
        ? createPortal(
            activeFlights.map((flight) => (
              <FlyingTile
                key={flight.id}
                flight={flight}
                onRegisterEl={registerFlightEl}
                onRegisterAnim={registerFlightAnim}
                onComplete={handleFlightComplete}
              />
            )),
            document.body
          )
        : null}
    </div>
  );
}
