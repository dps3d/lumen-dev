import {
  loadVideoAudioTracksPreference,
  resolveInitialVideoAudioTracksState,
  saveVideoAudioTracksPreference,
} from '#lib/utils/video-audio-tracks-preferences.ts';
import { beforeEach, describe, expect, it } from 'vitest';

describe('video-audio-tracks-preferences', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('persists selected tracks and merges track volumes across videos', () => {
    saveVideoAudioTracksPreference({
      selectedTrackIndices: [1, 0],
      trackVolumes: { 0: 1, 1: 0.6, 2: 0.4 },
    });
    saveVideoAudioTracksPreference({
      selectedTrackIndices: [0, 1],
      trackVolumes: { 0: 0.85, 1: 0.6 },
    });

    expect(loadVideoAudioTracksPreference()).toEqual({
      selectedTrackIndices: [0, 1],
      trackVolumes: { 0: 0.85, 1: 0.6, 2: 0.4 },
    });
  });

  it('restores saved multi-track selection and volumes for subsequent videos', () => {
    const state = resolveInitialVideoAudioTracksState([{ trackIndex: 0 }, { trackIndex: 1 }, { trackIndex: 2 }], 0, {
      selectedTrackIndices: [0, 1],
      trackVolumes: { 0: 0.9, 1: 0.5, 3: 0.2 },
    });

    expect(state).toEqual({
      activeTrackIndices: [0, 1],
      trackVolumes: { 0: 0.9, 1: 0.5 },
    });
  });

  it('falls back to default track when no saved tracks exist on current video', () => {
    const state = resolveInitialVideoAudioTracksState([{ trackIndex: 0 }, { trackIndex: 1 }], 0, {
      selectedTrackIndices: [2],
      trackVolumes: { 2: 0.5 },
    });

    expect(state).toEqual({
      activeTrackIndices: [0],
      trackVolumes: {},
    });
  });

  it('preserves explicit mute-all selection', () => {
    const state = resolveInitialVideoAudioTracksState([{ trackIndex: 0 }, { trackIndex: 1 }], 0, {
      selectedTrackIndices: [],
      trackVolumes: { 0: 0.7 },
    });

    expect(state).toEqual({
      activeTrackIndices: [],
      trackVolumes: { 0: 0.7 },
    });
  });
});
