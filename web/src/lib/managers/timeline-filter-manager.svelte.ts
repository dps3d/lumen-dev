import type { TimelineManagerOptions } from '#lib/managers/timeline-manager/types.ts';
import { isPcClipAlbum } from '#lib/utils/lumen-albums.ts';
import { AssetVisibility, type AlbumResponseDto } from '@immich/sdk';

const STORAGE_KEY = 'lumen-timeline-filter';

export type PcClipsFilterMode = 'none' | 'all' | 'custom';

export interface TimelineFolderFilterState {
  includeMainTimeline: boolean;
  selectedFolderIds: string[];
  pcClipsMode: PcClipsFilterMode;
  selectedPcClipAlbumIds: string[];
}

export interface ResolvedTimelineFilter {
  options: TimelineManagerOptions;
  isDefault: boolean;
  isEmptySelection: boolean;
  selectedFolderIds: string[];
  activePcClipIds: string[];
}

const DEFAULT_STATE: TimelineFolderFilterState = {
  includeMainTimeline: true,
  selectedFolderIds: [],
  pcClipsMode: 'none',
  selectedPcClipAlbumIds: [],
};

const normalizeIdList = (values: unknown): string[] => {
  if (!Array.isArray(values)) {
    return [];
  }
  return [...new Set(values.filter((value): value is string => typeof value === 'string' && value.length > 0))];
};

const loadStoredState = (): TimelineFolderFilterState => {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_STATE };
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_STATE };
    }
    const parsed = JSON.parse(raw) as Partial<TimelineFolderFilterState>;
    const pcClipsMode: PcClipsFilterMode =
      parsed.pcClipsMode === 'all' || parsed.pcClipsMode === 'custom' || parsed.pcClipsMode === 'none'
        ? parsed.pcClipsMode
        : 'none';

    return {
      includeMainTimeline: typeof parsed.includeMainTimeline === 'boolean' ? parsed.includeMainTimeline : true,
      selectedFolderIds: normalizeIdList(parsed.selectedFolderIds),
      pcClipsMode,
      selectedPcClipAlbumIds: normalizeIdList(parsed.selectedPcClipAlbumIds),
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
};

class TimelineFilterManager {
  includeMainTimeline = $state(true);
  selectedFolderIds = $state<string[]>([]);
  pcClipsMode = $state<PcClipsFilterMode>('none');
  selectedPcClipAlbumIds = $state<string[]>([]);

  constructor() {
    this.reload();
  }

  reload() {
    const stored = loadStoredState();
    this.includeMainTimeline = stored.includeMainTimeline;
    this.selectedFolderIds = stored.selectedFolderIds;
    this.pcClipsMode = stored.pcClipsMode;
    this.selectedPcClipAlbumIds = stored.selectedPcClipAlbumIds;
  }

  #persist() {
    if (typeof localStorage === 'undefined') {
      return;
    }

    const payload: TimelineFolderFilterState = {
      includeMainTimeline: this.includeMainTimeline,
      selectedFolderIds: this.selectedFolderIds,
      pcClipsMode: this.pcClipsMode,
      selectedPcClipAlbumIds: this.selectedPcClipAlbumIds,
    };

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      return;
    }
  }

  reset() {
    this.includeMainTimeline = true;
    this.selectedFolderIds = [];
    this.pcClipsMode = 'none';
    this.selectedPcClipAlbumIds = [];
    this.#persist();
  }

  toggleMainTimeline() {
    this.includeMainTimeline = !this.includeMainTimeline;
    this.#persist();
  }

  toggleFolder(albumId: string) {
    if (this.selectedFolderIds.includes(albumId)) {
      this.selectedFolderIds = this.selectedFolderIds.filter((id) => id !== albumId);
    } else {
      this.selectedFolderIds = [...this.selectedFolderIds, albumId];
    }
    this.#persist();
  }

  toggleAllPcClips() {
    this.pcClipsMode = this.pcClipsMode === 'all' ? 'none' : 'all';
    this.selectedPcClipAlbumIds = [];
    this.#persist();
  }

  togglePcClipAlbum(albumId: string, allPcClipAlbumIds: string[]) {
    let nextIds: string[];
    if (this.pcClipsMode === 'all') {
      nextIds = allPcClipAlbumIds.filter((id) => id !== albumId);
    } else if (this.pcClipsMode === 'none') {
      nextIds = [albumId];
    } else if (this.selectedPcClipAlbumIds.includes(albumId)) {
      nextIds = this.selectedPcClipAlbumIds.filter((id) => id !== albumId);
    } else {
      nextIds = [...this.selectedPcClipAlbumIds, albumId];
    }

    const validNext = nextIds.filter((id) => allPcClipAlbumIds.includes(id));
    if (validNext.length === 0) {
      this.pcClipsMode = 'none';
      this.selectedPcClipAlbumIds = [];
    } else if (allPcClipAlbumIds.length > 0 && validNext.length >= allPcClipAlbumIds.length) {
      this.pcClipsMode = 'all';
      this.selectedPcClipAlbumIds = [];
    } else {
      this.pcClipsMode = 'custom';
      this.selectedPcClipAlbumIds = validNext;
    }

    this.#persist();
  }

  isPcClipAlbumSelected(albumId: string): boolean {
    if (this.pcClipsMode === 'all') {
      return true;
    }
    if (this.pcClipsMode === 'none') {
      return false;
    }
    return this.selectedPcClipAlbumIds.includes(albumId);
  }

  resolve(
    albums: Pick<AlbumResponseDto, 'id' | 'lumenCategory'>[],
    mediaType?: 'image' | 'video',
  ): ResolvedTimelineFilter {
    const pcClipIds = albums.filter((album) => isPcClipAlbum(album)).map((album) => album.id);
    const pcClipIdSet = new Set(pcClipIds);
    const regularFolderIdSet = new Set(albums.filter((album) => !isPcClipAlbum(album)).map((album) => album.id));

    const activePcClipIds =
      this.pcClipsMode === 'all'
        ? pcClipIds
        : this.pcClipsMode === 'custom'
          ? this.selectedPcClipAlbumIds.filter((id) => pcClipIdSet.has(id))
          : [];

    const activeRegularFolderIds = this.selectedFolderIds.filter((id) => regularFolderIdSet.has(id));
    const combinedAlbumIds = [...new Set([...activeRegularFolderIds, ...activePcClipIds])].sort();

    const isDefault = this.includeMainTimeline && combinedAlbumIds.length === 0 && this.pcClipsMode === 'none';
    const isEmptySelection = !this.includeMainTimeline && combinedAlbumIds.length === 0;

    if (this.includeMainTimeline && combinedAlbumIds.length === 0) {
      return {
        options: {
          visibility: AssetVisibility.Timeline,
          withStacked: true,
          withPartners: true,
          mediaType,
        },
        isDefault,
        isEmptySelection: false,
        selectedFolderIds: activeRegularFolderIds,
        activePcClipIds,
      };
    }

    if (this.includeMainTimeline && combinedAlbumIds.length > 0) {
      return {
        options: {
          visibility: AssetVisibility.Timeline,
          withStacked: true,
          withPartners: true,
          albumIds: combinedAlbumIds,
          includeTimeline: true,
          mediaType,
        },
        isDefault: false,
        isEmptySelection: false,
        selectedFolderIds: activeRegularFolderIds,
        activePcClipIds,
      };
    }

    return {
      options: {
        withStacked: true,
        albumIds: combinedAlbumIds,
        includeTimeline: false,
        mediaType,
        deferInit: isEmptySelection,
      },
      isDefault: false,
      isEmptySelection,
      selectedFolderIds: activeRegularFolderIds,
      activePcClipIds,
    };
  }
}

export const timelineFilterManager = new TimelineFilterManager();
