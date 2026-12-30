<script lang="ts">
  import { timelineFilterManager } from '#lib/managers/timeline-filter-manager.svelte.ts';
  import { isPcClipAlbum } from '#lib/utils/lumen-albums.ts';
  import type { AlbumResponseDto } from '@immich/sdk';
  import { Icon } from '@immich/ui';
  import {
    mdiCheck,
    mdiChevronDown,
    mdiChevronRight,
    mdiClose,
    mdiFilterVariant,
    mdiFolderOutline,
    mdiFolderPlayOutline,
    mdiMinus,
  } from '@mdi/js';
  import { t } from 'svelte-i18n';

  interface Props {
    albums: AlbumResponseDto[];
  }

  let { albums }: Props = $props();

  let isOpen = $state(false);
  let pcClipsExpanded = $state(false);
  let containerEl: HTMLDivElement | undefined = $state();

  const pcClipAlbums = $derived(
    albums.filter((album) => isPcClipAlbum(album)).sort((a, b) => a.albumName.localeCompare(b.albumName)),
  );
  const regularAlbums = $derived(
    albums.filter((album) => !isPcClipAlbum(album)).sort((a, b) => a.albumName.localeCompare(b.albumName)),
  );
  const pcClipAlbumIds = $derived(pcClipAlbums.map((album) => album.id));
  const resolved = $derived(timelineFilterManager.resolve(albums));

  const pcClipsSelectionState = $derived.by<'none' | 'all' | 'partial'>(() => {
    if (pcClipAlbums.length === 0) {
      return 'none';
    }
    if (timelineFilterManager.pcClipsMode === 'all' || resolved.activePcClipIds.length === pcClipAlbums.length) {
      return 'all';
    }
    if (resolved.activePcClipIds.length > 0) {
      return 'partial';
    }
    return 'none';
  });

  const activeSummary = $derived.by(() => {
    if (resolved.isDefault) {
      return null;
    }

    const parts: string[] = [];
    if (timelineFilterManager.includeMainTimeline) {
      parts.push($t('lumen_timeline_filter_phone_default'));
    }
    if (pcClipsSelectionState === 'all') {
      parts.push($t('lumen_timeline_filter_pc_clips_all'));
    } else if (pcClipsSelectionState === 'partial') {
      parts.push(
        $t('lumen_timeline_filter_pc_clips_some', {
          values: { selected: resolved.activePcClipIds.length, total: pcClipAlbums.length },
        }),
      );
    }
    if (resolved.selectedFolderIds.length > 0) {
      const selectedNames = regularAlbums
        .filter((album) => resolved.selectedFolderIds.includes(album.id))
        .map((album) => album.albumName);
      if (selectedNames.length === 1) {
        parts.push(selectedNames[0]);
      } else if (selectedNames.length > 1) {
        parts.push(`${selectedNames[0]} +${selectedNames.length - 1}`);
      }
    }

    if (parts.length === 0) {
      return $t('lumen_timeline_filter_empty');
    }
    return parts.join(' · ');
  });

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

{#if albums.length > 0}
  <div bind:this={containerEl} class="relative z-20 flex items-center gap-2 px-4 pt-3 pb-1">
    <button
      type="button"
      class="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors {resolved.isDefault
        ? 'border-gray-200 bg-white/80 text-gray-700 hover:bg-gray-100 dark:border-white/15 dark:bg-white/5 dark:text-gray-200 dark:hover:bg-white/10'
        : 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/15 dark:border-primary/50 dark:bg-primary/20 dark:text-white'}"
      aria-expanded={isOpen}
      aria-haspopup="dialog"
      data-testid="timeline-folder-filter-button"
      onclick={() => (isOpen = !isOpen)}
    >
      <Icon icon={mdiFilterVariant} size="16" />
      <span>{$t('lumen_timeline_filter')}</span>
      {#if activeSummary}
        <span class="max-w-64 truncate opacity-85">· {activeSummary}</span>
      {/if}
    </button>

    {#if !resolved.isDefault}
      <button
        type="button"
        class="inline-flex size-7 items-center justify-center rounded-full border border-gray-200 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800 dark:border-white/15 dark:text-gray-300 dark:hover:bg-white/10 dark:hover:text-white"
        title={$t('lumen_timeline_filter_reset')}
        aria-label={$t('lumen_timeline_filter_reset')}
        onclick={() => timelineFilterManager.reset()}
      >
        <Icon icon={mdiClose} size="15" />
      </button>
    {/if}

    {#if isOpen}
      <div
        role="dialog"
        aria-label={$t('lumen_timeline_filter_title')}
        class="absolute inset-s-4 top-full z-30 mt-1.5 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-gray-200 bg-white p-2.5 text-sm shadow-xl dark:border-white/15 dark:bg-neutral-900 dark:text-white"
      >
        <div class="mb-2 flex items-center justify-between gap-2 px-1.5 py-0.5">
          <span class="font-semibold">{$t('lumen_timeline_filter_title')}</span>
          {#if !resolved.isDefault}
            <button
              type="button"
              class="text-xs font-medium text-primary hover:underline"
              onclick={() => timelineFilterManager.reset()}
            >
              {$t('lumen_timeline_filter_reset')}
            </button>
          {/if}
        </div>

        <button
          type="button"
          class="flex w-full items-start gap-2.5 rounded-xl p-2 text-start transition-colors hover:bg-gray-100 dark:hover:bg-white/10"
          onclick={() => timelineFilterManager.toggleMainTimeline()}
        >
          <span
            class="mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded-sm border transition-colors {timelineFilterManager.includeMainTimeline
              ? 'border-primary bg-primary text-white'
              : 'border-gray-300 bg-transparent text-transparent dark:border-white/35'}"
          >
            <Icon icon={mdiCheck} size="13" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block font-medium">{$t('lumen_timeline_filter_phone_default')}</span>
            <span class="block text-xs text-gray-500 dark:text-white/60">
              {$t('lumen_timeline_filter_phone_hint')}
            </span>
          </span>
        </button>

        {#if pcClipAlbums.length > 0}
          <div class="mt-2 border-t border-gray-100 pt-2 dark:border-white/10">
            <div class="flex items-center gap-1 rounded-xl p-1 hover:bg-gray-100 dark:hover:bg-white/10">
              <button
                type="button"
                class="flex min-w-0 flex-1 items-center gap-2.5 p-1 text-start"
                onclick={() => timelineFilterManager.toggleAllPcClips()}
              >
                <span
                  class="flex size-4.5 shrink-0 items-center justify-center rounded-sm border transition-colors {pcClipsSelectionState ===
                  'none'
                    ? 'border-gray-300 bg-transparent text-transparent dark:border-white/35'
                    : 'border-primary bg-primary text-white'}"
                >
                  <Icon icon={pcClipsSelectionState === 'partial' ? mdiMinus : mdiCheck} size="13" />
                </span>
                <Icon icon={mdiFolderPlayOutline} size="17" class="shrink-0 opacity-75" />
                <span class="min-w-0 flex-1 truncate font-medium">{$t('lumen_timeline_filter_pc_clips_all')}</span>
                <span class="shrink-0 text-xs text-gray-500 tabular-nums dark:text-white/60">
                  {pcClipsSelectionState === 'partial'
                    ? `${resolved.activePcClipIds.length}/${pcClipAlbums.length}`
                    : pcClipAlbums.length}
                </span>
              </button>

              <button
                type="button"
                class="flex size-7 shrink-0 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-200 dark:text-white/70 dark:hover:bg-white/15"
                aria-expanded={pcClipsExpanded}
                aria-label={$t('lumen_pc_clips_folder')}
                onclick={() => (pcClipsExpanded = !pcClipsExpanded)}
              >
                <Icon icon={pcClipsExpanded ? mdiChevronDown : mdiChevronRight} size="18" />
              </button>
            </div>

            {#if pcClipsExpanded}
              <div class="mt-1 flex max-h-44 flex-col gap-0.5 overflow-y-auto ps-5 pe-1">
                {#each pcClipAlbums as album (album.id)}
                  {const checked = $derived(timelineFilterManager.isPcClipAlbumSelected(album.id))}
                  <button
                    type="button"
                    class="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-xs transition-colors hover:bg-gray-100 dark:hover:bg-white/10"
                    onclick={() => timelineFilterManager.togglePcClipAlbum(album.id, pcClipAlbumIds)}
                  >
                    <span
                      class="flex size-4 shrink-0 items-center justify-center rounded-sm border transition-colors {checked
                        ? 'border-primary bg-primary text-white'
                        : 'border-gray-300 bg-transparent text-transparent dark:border-white/35'}"
                    >
                      <Icon icon={mdiCheck} size="12" />
                    </span>
                    <span class="min-w-0 flex-1 truncate">{album.albumName}</span>
                    <span class="shrink-0 text-[11px] text-gray-500 tabular-nums dark:text-white/55">
                      {album.assetCount}
                    </span>
                  </button>
                {/each}
              </div>
            {/if}
          </div>
        {/if}

        {#if regularAlbums.length > 0}
          <div class="mt-2 border-t border-gray-100 pt-2 dark:border-white/10">
            <div class="mb-1 px-2 text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-white/55">
              {$t('lumen_timeline_filter_folders')}
            </div>
            <div class="flex max-h-48 flex-col gap-0.5 overflow-y-auto">
              {#each regularAlbums as album (album.id)}
                {const checked = $derived(timelineFilterManager.selectedFolderIds.includes(album.id))}
                <button
                  type="button"
                  class="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-start text-xs transition-colors hover:bg-gray-100 dark:hover:bg-white/10"
                  onclick={() => timelineFilterManager.toggleFolder(album.id)}
                >
                  <span
                    class="flex size-4 shrink-0 items-center justify-center rounded-sm border transition-colors {checked
                      ? 'border-primary bg-primary text-white'
                      : 'border-gray-300 bg-transparent text-transparent dark:border-white/35'}"
                  >
                    <Icon icon={mdiCheck} size="12" />
                  </span>
                  <Icon icon={mdiFolderOutline} size="15" class="shrink-0 opacity-70" />
                  <span class="min-w-0 flex-1 truncate text-sm">{album.albumName}</span>
                  <span class="shrink-0 text-xs text-gray-500 tabular-nums dark:text-white/55">
                    {album.assetCount}
                  </span>
                </button>
              {/each}
            </div>
          </div>
        {/if}
      </div>
    {/if}
  </div>
{/if}
