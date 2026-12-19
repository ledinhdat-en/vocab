import { create } from 'zustand';

export interface ToastMessage {
  id: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
}

interface UIState {
  toasts: ToastMessage[];
  commandPaletteOpen: boolean;
  quickAddOpen: boolean;
  quickAddInitialTerm: string;
  detailItemId: string | null;
  mobileNavOpen: boolean;
  swUpdateReady: boolean;

  pushToast: (message: string, type?: ToastMessage['type']) => void;
  dismissToast: (id: string) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  openQuickAdd: (initialTerm?: string) => void;
  closeQuickAdd: () => void;
  openWordDetail: (itemId: string) => void;
  closeWordDetail: () => void;
  setMobileNavOpen: (open: boolean) => void;
  setSwUpdateReady: (ready: boolean) => void;
}

export const useUIStore = create<UIState>((set) => ({
  toasts: [],
  commandPaletteOpen: false,
  quickAddOpen: false,
  quickAddInitialTerm: '',
  detailItemId: null,
  mobileNavOpen: false,
  swUpdateReady: false,

  pushToast: (message, type = 'info') => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    set((state) => ({ toasts: [...state.toasts.slice(-4), { id, message, type }] }));
    setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
    }, 3800);
  },

  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  openQuickAdd: (initialTerm = '') => set({ quickAddOpen: true, quickAddInitialTerm: initialTerm }),
  closeQuickAdd: () => set({ quickAddOpen: false, quickAddInitialTerm: '' }),
  openWordDetail: (itemId) => set({ detailItemId: itemId }),
  closeWordDetail: () => set({ detailItemId: null }),
  setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
  setSwUpdateReady: (ready) => set({ swUpdateReady: ready }),
}));
