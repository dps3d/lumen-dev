import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { sidebarStore } from '#lib/stores/sidebar.svelte.ts';
import { browser } from '$app/env';

export type LumenUiMode = 'studio' | 'cinema';

const MODE_STORAGE_KEY = 'lumen-ui-mode';
const INSPECTOR_STORAGE_KEY = 'lumen-inspector-open';
const STUDIO_SIDEBAR_STORAGE_KEY = 'lumen-studio-sidebar-open';
const MODE_ANIMATION_STORAGE_KEY = 'lumen-mode-animation';
const POPUP_VIEWER_STORAGE_KEY = 'lumen-popup-viewer';

const safeGetStorage = (key: string): string | null => {
  if (!browser) {
    return null;
  }
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const safeSetStorage = (key: string, value: string): void => {
  if (!browser) {
    return;
  }
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage access errors in restricted/private browser contexts
  }
};

class LumenUiStore {
  mode = $state<LumenUiMode>('cinema');
  inspectorOpen = $state(true);
  studioSidebarOpen = $state(true);
  cinemaSidebarOpen = $state(false);
  modeAnimationEnabled = $state(true);
  popupViewerEnabled = $state(true);
  hoveredAssetId = $state<string | null>(null);
  lastInspectedAssetId = $state<string | null>(null);
  inspectorPinned = $state(false);

  transition = $state<{ active: boolean; target: LumenUiMode; seq: number }>({
    active: false,
    target: 'cinema',
    seq: 0,
  });

  isStudio = $derived(this.mode === 'studio');
  isCinema = $derived(this.mode === 'cinema');
  isDesktopSidebarOpen = $derived(this.isCinema ? this.cinemaSidebarOpen : this.studioSidebarOpen);

  #hoverTimer: ReturnType<typeof setTimeout> | null = null;
  #swapTimer: ReturnType<typeof setTimeout> | null = null;
  #endTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    if (browser) {
      const savedMode = safeGetStorage(MODE_STORAGE_KEY);
      if (savedMode === 'studio' || savedMode === 'cinema') {
        this.mode = savedMode;
      }

      const savedInspector = safeGetStorage(INSPECTOR_STORAGE_KEY);
      if (savedInspector !== null) {
        this.inspectorOpen = savedInspector === 'true';
      }

      const savedStudioSidebar = safeGetStorage(STUDIO_SIDEBAR_STORAGE_KEY);
      if (savedStudioSidebar !== null) {
        this.studioSidebarOpen = savedStudioSidebar === 'true';
      }

      const savedAnim = safeGetStorage(MODE_ANIMATION_STORAGE_KEY);
      if (savedAnim !== null) {
        this.modeAnimationEnabled = savedAnim === 'true';
      }

      const savedPopupViewer = safeGetStorage(POPUP_VIEWER_STORAGE_KEY);
      if (savedPopupViewer !== null) {
        this.popupViewerEnabled = savedPopupViewer === 'true';
      }

      this.#applyDomAttribute(this.mode);
    }

    eventManager.on({
      SessionLocked: () => this.clearInspection(),
      AuthLogout: () => this.clearInspection(),
    });
  }

  clearInspection() {
    if (this.#hoverTimer) {
      clearTimeout(this.#hoverTimer);
      this.#hoverTimer = null;
    }
    this.hoveredAssetId = null;
    this.lastInspectedAssetId = null;
    this.inspectorPinned = false;
  }

  #applyDomAttribute(mode: LumenUiMode) {
    if (browser) {
      document.documentElement.dataset.lumenMode = mode;
    }
  }

  #commitMode(mode: LumenUiMode) {
    this.mode = mode;
    if (mode === 'cinema') {
      this.cinemaSidebarOpen = false;
    }
    sidebarStore.reset();
    this.#applyDomAttribute(mode);
    safeSetStorage(MODE_STORAGE_KEY, mode);
  }

  setMode(mode: LumenUiMode) {
    if (mode === this.mode) {
      return;
    }

    if (this.#swapTimer) {
      clearTimeout(this.#swapTimer);
      this.#swapTimer = null;
    }
    if (this.#endTimer) {
      clearTimeout(this.#endTimer);
      this.#endTimer = null;
    }

    if (!browser || !this.modeAnimationEnabled) {
      this.transition = { active: false, target: mode, seq: this.transition.seq + 1 };
      this.#commitMode(mode);
      return;
    }

    const nextSeq = this.transition.seq + 1;
    this.transition = { active: true, target: mode, seq: nextSeq };

    // Apply theme & layout right as the shutter pulse crests
    this.#swapTimer = setTimeout(() => {
      this.#commitMode(mode);
      this.#swapTimer = null;
    }, 120);

    this.#endTimer = setTimeout(() => {
      if (this.transition.seq === nextSeq) {
        this.transition = { active: false, target: mode, seq: nextSeq };
      }
      this.#endTimer = null;
    }, 560);
  }

  toggleMode() {
    this.setMode(this.mode === 'studio' ? 'cinema' : 'studio');
  }

  toggleInspector() {
    this.inspectorOpen = !this.inspectorOpen;
    safeSetStorage(INSPECTOR_STORAGE_KEY, String(this.inspectorOpen));
  }

  toggleDesktopSidebar() {
    sidebarStore.reset();
    if (this.isCinema) {
      this.cinemaSidebarOpen = !this.cinemaSidebarOpen;
    } else {
      this.studioSidebarOpen = !this.studioSidebarOpen;
      safeSetStorage(STUDIO_SIDEBAR_STORAGE_KEY, String(this.studioSidebarOpen));
    }
  }

  setModeAnimationEnabled(enabled: boolean) {
    this.modeAnimationEnabled = enabled;
    safeSetStorage(MODE_ANIMATION_STORAGE_KEY, String(enabled));
  }

  setPopupViewerEnabled(enabled: boolean) {
    this.popupViewerEnabled = enabled;
    safeSetStorage(POPUP_VIEWER_STORAGE_KEY, String(enabled));
  }

  toggleInspectorPin() {
    this.inspectorPinned = !this.inspectorPinned;
  }

  setHoveredAsset(assetId: string) {
    this.hoveredAssetId = assetId;
    if (this.#hoverTimer) {
      clearTimeout(this.#hoverTimer);
      this.#hoverTimer = null;
    }
    if (this.inspectorPinned) {
      return;
    }
    // Wait 380ms of deliberate hover so passing over other photos toward the Inspector doesn't switch it
    this.#hoverTimer = setTimeout(() => {
      if (this.hoveredAssetId === assetId && !this.inspectorPinned) {
        this.lastInspectedAssetId = assetId;
      }
      this.#hoverTimer = null;
    }, 380);
  }

  clearHoveredAsset(assetId: string) {
    if (this.hoveredAssetId === assetId) {
      this.hoveredAssetId = null;
      if (this.#hoverTimer) {
        clearTimeout(this.#hoverTimer);
        this.#hoverTimer = null;
      }
    }
  }
}

export const lumenUiStore = new LumenUiStore();
