import { timelineFilterManager } from '#lib/managers/timeline-filter-manager.svelte.ts';
import { AssetVisibility, LumenCategory } from '@immich/sdk';
import { beforeEach, describe, expect, it } from 'vitest';

const sampleAlbums = [
  { id: 'album-phone', lumenCategory: LumenCategory.Device },
  { id: 'album-screens', lumenCategory: LumenCategory.Screenshots },
  { id: 'album-cs2', lumenCategory: LumenCategory.ClipGame },
  { id: 'album-val', lumenCategory: LumenCategory.ClipGame },
];

describe('timelineFilterManager', () => {
  beforeEach(() => {
    localStorage.clear();
    timelineFilterManager.reset();
  });

  it('defaults to main phone timeline only without extra album filters', () => {
    const resolved = timelineFilterManager.resolve(sampleAlbums);

    expect(resolved.isDefault).toBe(true);
    expect(resolved.isEmptySelection).toBe(false);
    expect(resolved.options).toEqual({
      visibility: AssetVisibility.Timeline,
      withStacked: true,
      withPartners: true,
      mediaType: undefined,
    });
  });

  it('supports selecting all PC clips alongside the main timeline', () => {
    timelineFilterManager.toggleAllPcClips();
    const resolved = timelineFilterManager.resolve(sampleAlbums, 'video');

    expect(resolved.isDefault).toBe(false);
    expect(resolved.activePcClipIds).toEqual(['album-cs2', 'album-val']);
    expect(resolved.options).toEqual({
      visibility: AssetVisibility.Timeline,
      withStacked: true,
      withPartners: true,
      albumIds: ['album-cs2', 'album-val'],
      includeTimeline: true,
      mediaType: 'video',
    });
  });

  it('supports selecting individual games and toggling off from all mode', () => {
    const pcClipIds = ['album-cs2', 'album-val'];
    timelineFilterManager.toggleAllPcClips();
    timelineFilterManager.togglePcClipAlbum('album-val', pcClipIds);

    expect(timelineFilterManager.pcClipsMode).toBe('custom');
    expect(timelineFilterManager.isPcClipAlbumSelected('album-cs2')).toBe(true);
    expect(timelineFilterManager.isPcClipAlbumSelected('album-val')).toBe(false);

    timelineFilterManager.togglePcClipAlbum('album-val', pcClipIds);
    expect(timelineFilterManager.pcClipsMode).toBe('all');
  });

  it('supports filtering exclusively by chosen folders when main timeline is disabled', () => {
    timelineFilterManager.toggleMainTimeline();
    timelineFilterManager.toggleFolder('album-screens');
    timelineFilterManager.togglePcClipAlbum('album-cs2', ['album-cs2', 'album-val']);

    const resolved = timelineFilterManager.resolve(sampleAlbums);
    expect(resolved.isEmptySelection).toBe(false);
    expect(resolved.options).toEqual({
      withStacked: true,
      albumIds: ['album-cs2', 'album-screens'],
      includeTimeline: false,
      mediaType: undefined,
      deferInit: false,
    });
  });

  it('persists state in localStorage across reloads', () => {
    timelineFilterManager.toggleFolder('album-screens');
    timelineFilterManager.togglePcClipAlbum('album-cs2', ['album-cs2', 'album-val']);

    timelineFilterManager.reload();
    expect(timelineFilterManager.selectedFolderIds).toEqual(['album-screens']);
    expect(timelineFilterManager.pcClipsMode).toBe('custom');
    expect(timelineFilterManager.selectedPcClipAlbumIds).toEqual(['album-cs2']);
  });
});
