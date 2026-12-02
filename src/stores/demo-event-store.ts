import { create } from 'zustand';

import type { DemoEventCreateResult } from '@/types/event';

/**
 * Ergebnis des Anlegens der Demo, bis der Dialog geschlossen ist. Global
 * statt im Knopf: der Knopf verschwindet oft genau in dem Moment (die
 * leere Liste wird zur Tabelle), und mit ihm sonst der Dialog mit den PINs.
 */
interface DemoEventDialogState {
  result: DemoEventCreateResult | null;
  show: (result: DemoEventCreateResult) => void;
  clear: () => void;
}

export const useDemoEventDialog = create<DemoEventDialogState>((set) => ({
  result: null,
  show: (result) => set({ result }),
  clear: () => set({ result: null }),
}));
