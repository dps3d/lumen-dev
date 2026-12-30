import type { AssetAudioTrackResponseDto } from '@immich/sdk';

const STORAGE_KEY = 'lumen-video-audio-tracks';

export interface VideoAudioTracksPreference {
  selectedTrackIndices: number[];
  trackVolumes: Record<number, number>;
}

const clampVolume = (value: number): number => Math.max(0, Math.min(1, value));

const normalizeTrackIndices = (values: unknown): number[] | null => {
  if (!Array.isArray(values)) {
    return null;
  }

  const normalized = [
    ...new Set(
      values.filter((value): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0),
    ),
  ].sort((a, b) => a - b);

  return normalized;
};

const normalizeTrackVolumes = (values: unknown): Record<number, number> => {
  if (!values || typeof values !== 'object' || Array.isArray(values)) {
    return {};
  }

  const normalized: Record<number, number> = {};
  for (const [key, value] of Object.entries(values)) {
    const index = Number(key);
    if (Number.isSafeInteger(index) && index >= 0 && typeof value === 'number' && Number.isFinite(value)) {
      normalized[index] = clampVolume(value);
    }
  }
  return normalized;
};

export const loadVideoAudioTracksPreference = (): VideoAudioTracksPreference | null => {
  if (typeof localStorage === 'undefined') {
    return null;
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as Partial<VideoAudioTracksPreference>;
    const selectedTrackIndices = normalizeTrackIndices(parsed.selectedTrackIndices);
    if (selectedTrackIndices === null) {
      return null;
    }

    return {
      selectedTrackIndices,
      trackVolumes: normalizeTrackVolumes(parsed.trackVolumes),
    };
  } catch {
    return null;
  }
};

export const saveVideoAudioTracksPreference = (preference: VideoAudioTracksPreference): void => {
  if (typeof localStorage === 'undefined') {
    return;
  }

  const existing = loadVideoAudioTracksPreference();
  const mergedVolumes: Record<number, number> = {
    ...existing?.trackVolumes,
    ...normalizeTrackVolumes(preference.trackVolumes),
  };

  const payload: VideoAudioTracksPreference = {
    selectedTrackIndices: normalizeTrackIndices(preference.selectedTrackIndices) ?? [],
    trackVolumes: mergedVolumes,
  };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    return;
  }
};

export const resolveInitialVideoAudioTracksState = (
  tracks: Pick<AssetAudioTrackResponseDto, 'trackIndex'>[],
  defaultTrackIndex: number,
  saved: VideoAudioTracksPreference | null,
): { activeTrackIndices: number[]; trackVolumes: Record<number, number> } => {
  if (tracks.length === 0) {
    return { activeTrackIndices: [], trackVolumes: {} };
  }

  const availableIndices = new Set(tracks.map((track) => track.trackIndex));
  const trackVolumes: Record<number, number> = {};

  if (saved) {
    for (const track of tracks) {
      const savedVolume = saved.trackVolumes[track.trackIndex];
      if (typeof savedVolume === 'number' && Number.isFinite(savedVolume)) {
        trackVolumes[track.trackIndex] = clampVolume(savedVolume);
      }
    }

    if (saved.selectedTrackIndices.length === 0) {
      return { activeTrackIndices: [], trackVolumes };
    }

    const matched = saved.selectedTrackIndices.filter((index) => availableIndices.has(index));
    if (matched.length > 0) {
      return { activeTrackIndices: matched, trackVolumes };
    }
  }

  return {
    activeTrackIndices: availableIndices.has(defaultTrackIndex) ? [defaultTrackIndex] : [tracks[0].trackIndex],
    trackVolumes,
  };
};
