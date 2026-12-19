<script lang="ts">
  import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { eventManager } from '#lib/managers/event-manager.svelte.ts';
  import AssetDeleteConfirmModal from '#lib/modals/AssetDeleteConfirmModal.svelte';
  import { deleteAssetsMutation, getAssetInfoQuery, updateAssetsMutation } from '#lib/queries/asset.query.ts';
  import { createQuery, executeMutation, queryClient } from '#lib/queries/client.ts';
  import { restoreAssetsMutation } from '#lib/queries/trash.query.ts';
  import { Route } from '#lib/route.ts';
  import { handleDownloadAsset, handleFavoriteAssets } from '#lib/services/asset.service.ts';
  import { lumenUiStore } from '#lib/stores/lumen-ui.svelte.ts';
  import { locale } from '#lib/stores/preferences.store.ts';
  import { getAssetMediaUrl, handlePromiseError } from '#lib/utils.ts';
  import { getByteUnitString } from '#lib/utils/byte-units.ts';
  import { navigate } from '#lib/utils/navigation.ts';
  import { toTimelineAsset } from '#lib/utils/timeline-util.ts';
  import { AssetMediaSize, AssetVisibility } from '@immich/sdk';
  import { Button, Icon, IconButton, modalManager, toastManager } from '@immich/ui';
  import {
    mdiArchiveArrowDownOutline,
    mdiArchiveArrowUpOutline,
    mdiArrowExpand,
    mdiCalendarClock,
    mdiCameraOutline,
    mdiClose,
    mdiDownload,
    mdiHeart,
    mdiHeartOutline,
    mdiHistory,
    mdiImageOutline,
    mdiMapMarkerOutline,
    mdiPin,
    mdiPinOutline,
    mdiTagOutline,
    mdiTrashCanOutline,
  } from '@mdi/js';
  import { DateTime } from 'luxon';
  import { t } from 'svelte-i18n';

  const selectedCount = $derived(assetMultiSelectManager.assets.length);
  const inspectedId = $derived(assetMultiSelectManager.assets.at(-1)?.id ?? lumenUiStore.lastInspectedAssetId);

  const assetQuery = createQuery(() => ({
    ...getAssetInfoQuery({ ...authManager.params, id: inspectedId ?? '' }),
    enabled: Boolean(inspectedId),
  }));

  const asset = $derived(inspectedId ? assetQuery.data : undefined);
  const exif = $derived(asset?.exifInfo);

  const formattedDate = $derived.by(() => {
    if (!asset) {
      return '';
    }
    const raw = exif?.dateTimeOriginal ?? asset.localDateTime ?? asset.fileCreatedAt;
    return DateTime.fromISO(raw).setLocale($locale).toLocaleString(DateTime.DATETIME_MED);
  });

  const locationText = $derived(
    [exif?.city, exif?.state, exif?.country].filter(Boolean).join(', '),
  );

  const cameraTitle = $derived(
    [exif?.make, exif?.model].filter(Boolean).join(' '),
  );

  const exposureSpecs = $derived(
    [
      exif?.focalLength ? `${exif.focalLength}mm` : null,
      exif?.fNumber ? `f/${exif.fNumber}` : null,
      exif?.exposureTime ? `${exif.exposureTime}s` : null,
      exif?.iso ? `ISO ${exif.iso}` : null,
    ]
      .filter(Boolean)
      .join(' · '),
  );

  const extBadge = $derived.by(() => {
    const fileName = asset?.originalFileName;
    const dotIndex = fileName ? fileName.lastIndexOf('.') : -1;
    if (fileName && dotIndex > 0 && dotIndex < fileName.length - 1) {
      return fileName.slice(dotIndex + 1).toUpperCase();
    }
    return asset?.type ?? '';
  });

  const isOwner = $derived(Boolean(asset && authManager.authenticated && asset.ownerId === authManager.user.id));
  const isArchived = $derived(asset?.visibility === AssetVisibility.Archive);
  const mapHref = $derived(
    exif?.latitude != null && exif?.longitude != null
      ? Route.map({ zoom: 12, lat: exif.latitude, lng: exif.longitude })
      : null,
  );

  const onToggleFavorite = async () => {
    if (!asset) {
      return;
    }
    await handleFavoriteAssets([toTimelineAsset(asset)], !asset.isFavorite);
    await queryClient.invalidateQueries({ queryKey: getAssetInfoQuery({ ...authManager.params, id: asset.id }).queryKey });
  };

  const onToggleArchive = async () => {
    if (!asset) {
      return;
    }
    const currentAsset = asset;
    const wasArchived = isArchived;
    const nextVisibility = wasArchived ? AssetVisibility.Timeline : AssetVisibility.Archive;
    await executeMutation(
      () =>
        updateAssetsMutation({
          error: { toast: 'errors.unable_to_archive_unarchive', values: { archived: !wasArchived } },
        }),
      [{ assetBulkUpdateDto: { ids: [currentAsset.id], visibility: nextVisibility } }],
      {
        onSuccess: () => {
          if (wasArchived) {
            eventManager.emit('AssetsUnarchive', [toTimelineAsset({ ...currentAsset, visibility: nextVisibility })]);
          } else {
            eventManager.emit('AssetsArchive', [currentAsset.id]);
          }
          toastManager.primary(wasArchived ? $t('unarchive') : $t('archive'));
          void queryClient.invalidateQueries({
            queryKey: getAssetInfoQuery({ ...authManager.params, id: currentAsset.id }).queryKey,
          });
        },
      },
    );
  };

  const onMoveToTrash = async () => {
    if (!asset) {
      return;
    }
    const id = asset.id;
    const isPermanent = Boolean(asset.isTrashed);

    const confirmed = isPermanent
      ? await modalManager.show(AssetDeleteConfirmModal, { size: 1 })
      : await modalManager.showDialog({
          title: $t('lumen_trash_confirm_title'),
          prompt: $t('lumen_trash_confirm_prompt'),
          confirmText: $t('delete'),
          confirmColor: 'danger',
        });

    if (!confirmed) {
      return;
    }

    await executeMutation(deleteAssetsMutation, [{ assetBulkDeleteDto: { ids: [id], force: isPermanent } }], {
      onSuccess: () => {
        eventManager.emit('AssetsDelete', [id]);
        assetMultiSelectManager.removeAssetFromMultiselectGroup(id);
        if (lumenUiStore.lastInspectedAssetId === id) {
          lumenUiStore.lastInspectedAssetId = null;
          lumenUiStore.inspectorPinned = false;
        }
        toastManager.primary(isPermanent ? $t('delete') : $t('trash'));
      },
    });
  };

  const onRestoreFromTrash = async () => {
    if (!asset) {
      return;
    }
    const id = asset.id;
    await executeMutation(restoreAssetsMutation, [{ bulkIdsDto: { ids: [id] } }], {
      onSuccess: () => {
        eventManager.emit('AssetsRestore', [id]);
        assetMultiSelectManager.removeAssetFromMultiselectGroup(id);
        if (lumenUiStore.lastInspectedAssetId === id) {
          lumenUiStore.lastInspectedAssetId = null;
          lumenUiStore.inspectorPinned = false;
        }
        toastManager.primary($t('restore'));
      },
    });
  };
</script>

<aside
  aria-label="Photo Inspector"
  class="hidden w-76 shrink-0 flex-col border-s border-gray-200 bg-white/95 text-xs text-neutral-800 xl:flex {lumenUiStore.isCinema
    ? 'dark:border-zinc-900 dark:bg-[#09090b] dark:text-zinc-200'
    : 'dark:border-[#262a2f] dark:bg-[#15171a] dark:text-neutral-200'}"
>
  <div class="flex h-12 shrink-0 items-center justify-between border-b border-gray-200 px-3.5 dark:border-[#262a2f]">
    <div class="flex items-center gap-2">
      <span class="font-semibold tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
        {$t('lumen_inspector')}
      </span>
      {#if selectedCount > 0}
        <span class="rounded-full bg-immich-primary/15 px-2 py-0.5 font-semibold text-immich-primary dark:bg-immich-dark-primary/15 dark:text-immich-dark-primary">
          {$t('selected_count', { values: { count: selectedCount } })}
        </span>
      {/if}
    </div>
    <div class="flex items-center gap-0.5">
      <IconButton
        shape="round"
        size="small"
        variant="ghost"
        color={lumenUiStore.inspectorPinned ? 'primary' : 'secondary'}
        icon={lumenUiStore.inspectorPinned ? mdiPin : mdiPinOutline}
        title={lumenUiStore.inspectorPinned ? $t('lumen_unpin_inspector') : $t('lumen_pin_inspector')}
        aria-label={lumenUiStore.inspectorPinned ? $t('lumen_unpin_inspector') : $t('lumen_pin_inspector')}
        onclick={() => lumenUiStore.toggleInspectorPin()}
      />
      <IconButton
        shape="round"
        size="small"
        variant="ghost"
        color="secondary"
        icon={mdiClose}
        title={$t('lumen_hide_inspector')}
        aria-label={$t('lumen_hide_inspector')}
        onclick={() => lumenUiStore.toggleInspector()}
      />
    </div>
  </div>

  {#if asset}
    <div class="immich-scrollbar flex-1 space-y-4 overflow-y-auto p-3.5">
      <!-- Preview Thumbnail -->
      <div class="relative">
        {#if lumenUiStore.isCinema}
          <img
            src={getAssetMediaUrl({ id: asset.id, size: AssetMediaSize.Thumbnail, cacheKey: asset.thumbhash })}
            alt=""
            aria-hidden="true"
            class="pointer-events-none absolute -inset-2 size-[calc(100%+16px)] max-w-none rounded-xl object-cover opacity-55 blur-xl saturate-150"
          />
        {/if}
        <button
          type="button"
          onclick={() => void navigate({ targetRoute: 'current', assetId: asset.id })}
          class="group relative block aspect-4/3 w-full overflow-hidden rounded-lg border border-gray-200 bg-neutral-100 dark:border-[#2a2e34] dark:bg-[#101113]"
        >
        <img
          src={getAssetMediaUrl({ id: asset.id, size: AssetMediaSize.Thumbnail, cacheKey: asset.thumbhash })}
          alt={asset.originalFileName}
          class="size-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
        />
        <div class="absolute inset-x-0 bottom-0 flex items-center justify-between bg-linear-to-t from-black/75 via-black/30 to-transparent p-2.5 text-white">
          <span class="truncate font-medium">{asset.originalFileName}</span>
          <div class="flex shrink-0 items-center gap-1.5">
            {#if asset.isFavorite}
              <Icon icon={mdiHeart} size="14" class="text-rose-400" />
            {/if}
            {#if extBadge}
              <span class="rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-semibold backdrop-blur-xs">
                {extBadge}
              </span>
            {/if}
          </div>
        </div>
        </button>
      </div>

      <!-- Quick Organize Actions (Favorite / Archive / Trash or Restore / Delete in Trash) -->
      {#if isOwner}
        {#if asset.isTrashed}
          <div class="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onclick={() => handlePromiseError(onRestoreFromTrash())}
              title={$t('restore')}
              class="flex items-center justify-center gap-1 rounded-md border border-gray-200 bg-gray-50 py-1.5 font-medium text-immich-primary transition hover:bg-gray-100 dark:border-[#262a2f] dark:bg-[#1c1f24] dark:text-immich-dark-primary dark:hover:bg-[#252930]"
            >
              <Icon icon={mdiHistory} size="15" />
              <span class="truncate">{$t('restore')}</span>
            </button>
            <button
              type="button"
              onclick={() => handlePromiseError(onMoveToTrash())}
              title={$t('delete')}
              class="flex items-center justify-center gap-1 rounded-md border border-gray-200 bg-gray-50 py-1.5 font-medium text-red-600 transition hover:bg-red-50 dark:border-[#262a2f] dark:bg-[#1c1f24] dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <Icon icon={mdiTrashCanOutline} size="15" />
              <span class="truncate">{$t('delete')}</span>
            </button>
          </div>
        {:else}
          <div class="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onclick={() => handlePromiseError(onToggleFavorite())}
              title={asset.isFavorite ? $t('unfavorite') : $t('favorite')}
              class="flex items-center justify-center gap-1 rounded-md border border-gray-200 bg-gray-50 py-1.5 font-medium transition hover:bg-gray-100 dark:border-[#262a2f] dark:bg-[#1c1f24] dark:hover:bg-[#252930] {asset.isFavorite
                ? 'text-rose-500 dark:text-rose-400'
                : ''}"
            >
              <Icon icon={asset.isFavorite ? mdiHeart : mdiHeartOutline} size="15" />
              <span class="truncate">{$t('favorite')}</span>
            </button>
            <button
              type="button"
              onclick={() => handlePromiseError(onToggleArchive())}
              title={isArchived ? $t('unarchive') : $t('archive')}
              class="flex items-center justify-center gap-1 rounded-md border border-gray-200 bg-gray-50 py-1.5 font-medium transition hover:bg-gray-100 dark:border-[#262a2f] dark:bg-[#1c1f24] dark:hover:bg-[#252930]"
            >
              <Icon icon={isArchived ? mdiArchiveArrowUpOutline : mdiArchiveArrowDownOutline} size="15" />
              <span class="truncate">{isArchived ? $t('unarchive') : $t('archive')}</span>
            </button>
            <button
              type="button"
              onclick={() => handlePromiseError(onMoveToTrash())}
              title={$t('delete')}
              class="flex items-center justify-center gap-1 rounded-md border border-gray-200 bg-gray-50 py-1.5 font-medium text-red-600 transition hover:bg-red-50 dark:border-[#262a2f] dark:bg-[#1c1f24] dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <Icon icon={mdiTrashCanOutline} size="15" />
              <span class="truncate">{$t('trash')}</span>
            </button>
          </div>
        {/if}
      {/if}

      <!-- Quick File Specs -->
      <div class="grid grid-cols-2 gap-2">
        {#if exif?.exifImageWidth && exif?.exifImageHeight}
          <div class="rounded-md border border-gray-200 bg-gray-50 p-2 dark:border-[#262a2f] dark:bg-[#1c1f24]">
            <div class="text-[11px] text-neutral-400">{$t('resolution')}</div>
            <div class="mt-0.5 font-medium">{exif.exifImageWidth} × {exif.exifImageHeight}</div>
          </div>
        {/if}
        {#if exif?.fileSizeInByte}
          <div class="rounded-md border border-gray-200 bg-gray-50 p-2 dark:border-[#262a2f] dark:bg-[#1c1f24]">
            <div class="text-[11px] text-neutral-400">{$t('lumen_original_size')}</div>
            <div class="mt-0.5 font-medium text-immich-primary dark:text-immich-dark-primary">
              {getByteUnitString(exif.fileSizeInByte, $locale)}
            </div>
          </div>
        {/if}
      </div>

      <!-- Metadata Rows -->
      <div class="space-y-3 border-t border-gray-200 pt-3 dark:border-[#262a2f]">
        {#if formattedDate}
          <div class="flex items-start gap-2.5">
            <Icon icon={mdiCalendarClock} size="16" class="mt-0.5 shrink-0 text-neutral-400" />
            <div>
              <div class="font-medium">{formattedDate}</div>
              {#if exif?.timeZone}
                <div class="text-neutral-400">{exif.timeZone}</div>
              {/if}
            </div>
          </div>
        {/if}

        {#if cameraTitle || exposureSpecs || exif?.lensModel}
          <div class="flex items-start gap-2.5">
            <Icon icon={mdiCameraOutline} size="16" class="mt-0.5 shrink-0 text-neutral-400" />
            <div class="min-w-0 space-y-0.5">
              {#if cameraTitle}
                <div class="truncate font-medium">{cameraTitle}</div>
              {/if}
              {#if exif?.lensModel}
                <div class="truncate text-neutral-400">{exif.lensModel}</div>
              {/if}
              {#if exposureSpecs}
                <div class="font-mono text-[11px] text-immich-primary dark:text-immich-dark-primary">
                  {exposureSpecs}
                </div>
              {/if}
            </div>
          </div>
        {/if}

        {#if locationText}
          {#if mapHref}
            <a
              href={mapHref}
              class="flex items-start gap-2.5 text-immich-primary transition hover:underline dark:text-immich-dark-primary"
            >
              <Icon icon={mdiMapMarkerOutline} size="16" class="mt-0.5 shrink-0" />
              <div class="font-medium">{locationText}</div>
            </a>
          {:else}
            <div class="flex items-start gap-2.5">
              <Icon icon={mdiMapMarkerOutline} size="16" class="mt-0.5 shrink-0 text-neutral-400" />
              <div class="font-medium">{locationText}</div>
            </div>
          {/if}
        {/if}
      </div>

      <!-- People -->
      {#if asset.people && asset.people.length > 0}
        <div class="space-y-1.5 border-t border-gray-200 pt-3 dark:border-[#262a2f]">
          <div class="font-medium text-neutral-400">{$t('people')} ({asset.people.length})</div>
          <div class="flex flex-wrap gap-1.5">
            {#each asset.people as person (person.id)}
              <span class="rounded-full border border-gray-200 bg-gray-100 px-2.5 py-0.5 font-medium dark:border-[#2a2e34] dark:bg-[#1e2126]">
                {person.name || $t('lumen_unnamed_person')}
              </span>
            {/each}
          </div>
        </div>
      {/if}

      <!-- Tags -->
      {#if asset.tags && asset.tags.length > 0}
        <div class="space-y-1.5 border-t border-gray-200 pt-3 dark:border-[#262a2f]">
          <div class="flex items-center gap-1 font-medium text-neutral-400">
            <Icon icon={mdiTagOutline} size="14" />
            <span>{$t('tags')}</span>
          </div>
          <div class="flex flex-wrap gap-1.5">
            {#each asset.tags as tag (tag.id)}
              <span class="rounded-md bg-immich-primary/12 px-2 py-0.5 font-medium text-immich-primary dark:bg-immich-dark-primary/15 dark:text-immich-dark-primary">
                #{tag.value}
              </span>
            {/each}
          </div>
        </div>
      {/if}
    </div>

    <div class="flex shrink-0 items-center gap-2 border-t border-gray-200 p-3 dark:border-[#262a2f]">
      <Button
        size="small"
        variant="ghost"
        color="secondary"
        leadingIcon={mdiArrowExpand}
        class="flex-1"
        onclick={() => void navigate({ targetRoute: 'current', assetId: asset.id })}
      >
        {$t('open')}
      </Button>
      <Button
        size="small"
        variant="filled"
        color="primary"
        leadingIcon={mdiDownload}
        class="flex-1"
        onclick={() => handlePromiseError(handleDownloadAsset(asset, { edited: true }))}
      >
        {$t('lumen_original_file')}
      </Button>
    </div>
  {:else}
    <div class="flex flex-1 flex-col items-center justify-center gap-2.5 p-6 text-center text-neutral-400">
      <Icon icon={mdiImageOutline} size="32" class="opacity-40" />
      <p class="leading-relaxed">
        {$t('lumen_inspector_empty')}
      </p>
    </div>
  {/if}
</aside>
