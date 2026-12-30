<script lang="ts">
  import { getAssetMediaUrl } from '#lib/utils.ts';
  import type { AlbumResponseDto } from '@immich/sdk';
  import { Icon } from '@immich/ui';
  import { mdiFolderPlayOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';

  interface Props {
    albums: AlbumResponseDto[];
    href: string;
  }

  let { albums, href }: Props = $props();

  const previewAssetIds = $derived(
    albums
      .map((album) => album.albumThumbnailAssetId)
      .filter((id): id is string => Boolean(id))
      .slice(0, 4),
  );

  const totalAssets = $derived(albums.reduce((sum, album) => sum + album.assetCount, 0));
</script>

<a
  {href}
  class="group relative block h-fit rounded-2xl border border-transparent p-5 transition-colors hover:border-gray-200 hover:bg-gray-100 dark:hover:border-gray-800 dark:hover:bg-gray-900"
  data-testid="pc-clips-folder-card"
>
  <div
    class="relative aspect-square w-full overflow-hidden rounded-xl bg-gray-100 transition-all duration-300 group-hover:shadow-lg dark:bg-immich-dark-gray"
  >
    {#if previewAssetIds.length >= 2}
      <div class="grid size-full grid-cols-2 grid-rows-2 gap-0.5 bg-black/10 dark:bg-black/30">
        {#each previewAssetIds as assetId (assetId)}
          <img
            src={getAssetMediaUrl({ id: assetId })}
            alt={$t('lumen_pc_clips_folder')}
            class="size-full object-cover"
            loading="lazy"
          />
        {/each}
        {#if previewAssetIds.length < 4}
          {#each Array.from({ length: 4 - previewAssetIds.length }, (_, idx) => idx) as idx (idx)}
            <div class="flex size-full items-center justify-center bg-gray-200/80 dark:bg-neutral-800/80">
              <Icon icon={mdiFolderPlayOutline} size="28" class="text-gray-400 dark:text-neutral-500" />
            </div>
          {/each}
        {/if}
      </div>
    {:else if previewAssetIds.length === 1}
      <img
        src={getAssetMediaUrl({ id: previewAssetIds[0] })}
        alt={$t('lumen_pc_clips_folder')}
        class="size-full object-cover"
        loading="lazy"
      />
    {:else}
      <div class="flex size-full items-center justify-center">
        <Icon icon={mdiFolderPlayOutline} size="56" class="text-gray-400 dark:text-neutral-500" />
      </div>
    {/if}

    <div
      class="absolute inset-s-2.5 bottom-2.5 flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm"
    >
      <Icon icon={mdiFolderPlayOutline} size="14" />
      <span>{albums.length}</span>
    </div>
  </div>

  <div class="mt-4">
    <p
      class="line-clamp-2 w-full text-lg/6 font-semibold wrap-break-word text-black group-hover:text-primary dark:text-white"
      title={$t('lumen_pc_clips_folder')}
    >
      {$t('lumen_pc_clips_folder')}
    </p>

    <span class="flex gap-2 text-sm dark:text-immich-dark-fg">
      <p>{$t('lumen_pc_clips_folder_count', { values: { count: albums.length } })}</p>
      <p>•</p>
      <p>{$t('items_count', { values: { count: totalAssets } })}</p>
    </span>
  </div>
</a>
