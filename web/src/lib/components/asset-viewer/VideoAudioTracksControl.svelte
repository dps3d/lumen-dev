<script lang="ts">
  import type { AssetAudioTrackResponseDto } from '@immich/sdk';
  import { Icon } from '@immich/ui';
  import { mdiCheck, mdiTuneVertical } from '@mdi/js';
  import { t } from 'svelte-i18n';

  interface Props {
    tracks: AssetAudioTrackResponseDto[];
    activeTrackIndices: number[];
    defaultTrackIndex: number;
    trackVolumes: Record<number, number>;
    onToggleTrack: (trackIndex: number) => void;
    onSelectSingleTrack: (trackIndex: number) => void;
    onSelectAllTracks: () => void;
    onTrackVolumeChange: (trackIndex: number, volume: number) => void;
  }

  let {
    tracks,
    activeTrackIndices,
    defaultTrackIndex,
    trackVolumes,
    onToggleTrack,
    onSelectSingleTrack,
    onSelectAllTracks,
    onTrackVolumeChange,
  }: Props = $props();

  let isOpen = $state(false);
  let containerEl: HTMLDivElement | undefined = $state();

  const allSelected = $derived(
    tracks.length > 0 && tracks.every((track) => activeTrackIndices.includes(track.trackIndex)),
  );
  const isDefaultOnly = $derived(activeTrackIndices.length === 1 && activeTrackIndices[0] === defaultTrackIndex);
  const showCountBadge = $derived(activeTrackIndices.length > 1 || activeTrackIndices.length === 0);

  const formatChannels = (channels: number | null): string | null => {
    if (!channels) {
      return null;
    }
    if (channels === 1) {
      return 'Mono';
    }
    if (channels === 2) {
      return 'Stereo';
    }
    return `${channels}ch`;
  };

  const getTrackMeta = (track: AssetAudioTrackResponseDto): string => {
    const parts: string[] = [];
    if (track.language && track.language !== 'und') {
      parts.push(track.language.toUpperCase());
    }
    if (track.codec) {
      parts.push(track.codec.toUpperCase());
    }
    const channels = formatChannels(track.channels);
    if (channels) {
      parts.push(channels);
    }
    return parts.join(' · ');
  };

  const trackItems = $derived(
    tracks.map((track) => {
      const number = track.trackIndex + 1;
      const isActive = activeTrackIndices.includes(track.trackIndex);
      return {
        trackIndex: track.trackIndex,
        number,
        title: `${number}. ${track.title || $t('audio_track_number', { values: { number } })}`,
        meta: getTrackMeta(track),
        isActive,
        isOnlyActive: isActive && activeTrackIndices.length === 1,
        volume: trackVolumes[track.trackIndex] ?? 1,
      };
    }),
  );

  $effect(() => {
    if (!isOpen) {
      return;
    }

    const onPointerDown = (event: PointerEvent) => {
      if (containerEl && !containerEl.contains(event.target as Node)) {
        isOpen = false;
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        isOpen = false;
      }
    };

    addEventListener('pointerdown', onPointerDown, { capture: true });
    addEventListener('keydown', onKeyDown, { capture: true });
    return () => {
      removeEventListener('pointerdown', onPointerDown, { capture: true });
      removeEventListener('keydown', onKeyDown, { capture: true });
    };
  });
</script>

<div bind:this={containerEl} class="relative flex shrink-0 items-center">
  <button
    type="button"
    class="relative flex size-10 items-center justify-center rounded-full text-white transition-colors hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
    aria-label={$t('audio_tracks')}
    aria-expanded={isOpen}
    aria-haspopup="dialog"
    title={$t('audio_tracks')}
    onclick={(event) => {
      event.stopPropagation();
      isOpen = !isOpen;
    }}
  >
    <Icon icon={mdiTuneVertical} />
    {#if showCountBadge}
      <span
        class="pointer-events-none absolute inset-e-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-white px-1 text-[10px] leading-none font-semibold text-black"
      >
        {activeTrackIndices.length}
      </span>
    {:else if !isDefaultOnly}
      <span class="pointer-events-none absolute inset-e-2 top-2 size-2 rounded-full bg-white"></span>
    {/if}
  </button>

  {#if isOpen}
    <div
      role="dialog"
      aria-label={$t('audio_tracks')}
      tabindex="-1"
      class="absolute inset-e-0 bottom-full z-20 mb-3 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-white/15 bg-neutral-900/95 p-2 text-white shadow-xl backdrop-blur-md"
      onclick={(event) => event.stopPropagation()}
      onpointerdown={(event) => event.stopPropagation()}
      onkeydown={(event) => event.stopPropagation()}
    >
      <div class="mb-1 flex items-center justify-between gap-2 px-2 py-1">
        <span class="text-sm font-semibold">{$t('audio_tracks')}</span>
        <button
          type="button"
          class="rounded-md px-2 py-0.5 text-xs font-medium transition-colors {allSelected
            ? 'bg-white text-black'
            : 'bg-white/10 text-white hover:bg-white/20'}"
          onclick={onSelectAllTracks}
        >
          {$t('audio_track_all')}
        </button>
      </div>

      <div class="flex max-h-72 flex-col gap-1 overflow-y-auto">
        {#each trackItems as item (item.trackIndex)}
          <div class="rounded-lg p-1.5 transition-colors {item.isActive ? 'bg-white/10' : 'hover:bg-white/5'}">
            <div class="flex items-center gap-2">
              <button
                type="button"
                role="checkbox"
                aria-checked={item.isActive}
                aria-label={item.title}
                class="flex size-5 shrink-0 items-center justify-center rounded-sm border transition-colors {item.isActive
                  ? 'border-white bg-white text-black'
                  : 'border-white/40 bg-transparent text-transparent hover:border-white/80'}"
                onclick={() => onToggleTrack(item.trackIndex)}
              >
                <Icon icon={mdiCheck} size="0.9em" />
              </button>

              <button
                type="button"
                class="min-w-0 flex-1 text-start"
                onclick={() => onSelectSingleTrack(item.trackIndex)}
              >
                <div class="truncate text-sm font-medium text-white">{item.title}</div>
                {#if item.meta}
                  <div class="truncate text-xs text-white/60">{item.meta}</div>
                {/if}
              </button>

              <button
                type="button"
                class="shrink-0 rounded-md px-2 py-0.5 text-xs font-medium transition-colors {item.isOnlyActive
                  ? 'bg-white text-black'
                  : 'bg-white/10 text-white/85 hover:bg-white/20 hover:text-white'}"
                onclick={() => onSelectSingleTrack(item.trackIndex)}
              >
                {$t('audio_track_only')}
              </button>
            </div>

            {#if item.isActive}
              <div class="mt-2 flex items-center gap-2 ps-7 pe-1">
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={item.volume}
                  aria-label={$t('audio_track_volume', { values: { number: item.number } })}
                  class="h-1 flex-1 cursor-pointer accent-white"
                  oninput={(event) => onTrackVolumeChange(item.trackIndex, Number(event.currentTarget.value))}
                />
                <span class="w-9 text-end text-xs text-white/75 tabular-nums">{Math.round(item.volume * 100)}%</span>
              </div>
            {/if}
          </div>
        {/each}
      </div>

      {#if activeTrackIndices.length === 0}
        <div class="px-2 pt-2 pb-1 text-xs text-white/65">{$t('audio_track_muted_all')}</div>
      {/if}
    </div>
  {/if}
</div>
