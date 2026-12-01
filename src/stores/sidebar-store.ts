import { create } from 'zustand';

interface SidebarState {
  isCollapsed: boolean;
  isFullscreen: boolean;
  isMobileOpen: boolean;
  /** Die Willkommens-Tour läuft: alle Gruppen offen, damit jedes Ziel sichtbar ist. */
  isTourActive: boolean;
  toggleCollapsed: () => void;
  setCollapsed: (collapsed: boolean) => void;
  setFullscreen: (fullscreen: boolean) => void;
  setMobileOpen: (open: boolean) => void;
  toggleMobileOpen: () => void;
  setTourActive: (active: boolean) => void;
}

export const useSidebarStore = create<SidebarState>((set) => ({
  isCollapsed: false,
  isFullscreen: false,
  isMobileOpen: false,
  isTourActive: false,
  toggleCollapsed: () => set((state) => ({ isCollapsed: !state.isCollapsed })),
  setCollapsed: (collapsed) => set({ isCollapsed: collapsed }),
  setFullscreen: (fullscreen) => set({ isFullscreen: fullscreen, isCollapsed: fullscreen }),
  setMobileOpen: (open) => set({ isMobileOpen: open }),
  toggleMobileOpen: () => set((state) => ({ isMobileOpen: !state.isMobileOpen })),
  setTourActive: (active) => set({ isTourActive: active }),
}));
