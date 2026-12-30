<script lang="ts">
  import ActionMenuItem from '#lib/components/ActionMenuItem.svelte';
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import MemoryCard from '#lib/components/memories/MemoryCard.svelte';
  import EmptyPlaceholder from '#lib/components/shared-components/EmptyPlaceholder.svelte';
  import ButtonContextMenu from '#lib/components/shared-components/context-menu/ButtonContextMenu.svelte';
  import AssetSelectControlBar from '#lib/components/timeline/AssetSelectControlBar.svelte';
  import Timeline from '#lib/components/timeline/Timeline.svelte';
  import TimelineFolderFilter from '#lib/components/timeline/TimelineFolderFilter.svelte';
  import DeleteAssetsAction from '#lib/components/timeline/actions/DeleteAssetsAction.svelte';
  import DownloadAction from '#lib/components/timeline/actions/DownloadAction.svelte';
  import LinkLivePhotoAction from '#lib/components/timeline/actions/LinkLivePhotoAction.svelte';
  import SelectAllAction from '#lib/components/timeline/actions/SelectAllAction.svelte';
  import SetVisibilityAction from '#lib/components/timeline/actions/SetVisibilityAction.svelte';
  import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { memoryManager } from '#lib/managers/memory-manager.svelte.ts';
  import { timelineFilterManager } from '#lib/managers/timeline-filter-manager.svelte.ts';
  import { TimelineManager } from '#lib/managers/timeline-manager/timeline-manager.svelte.ts';
  import { getAllAlbumsQuery } from '#lib/queries/album.query.ts';
  import { createQuery } from '#lib/queries/client.ts';
  import { searchMemoriesQuery } from '#lib/queries/memory.query.ts';
  import { Route } from '#lib/route.ts';
  import { getAssetBulkActions } from '#lib/services/asset.service.ts';
  import { getStackBulkActions } from '#lib/services/stack.service.ts';
  import { lumenUiStore } from '#lib/stores/lumen-ui.svelte.ts';
  import { getAssetMediaUrl, memoryLaneTitle } from '#lib/utils.ts';
  import { type OnLink, type OnUnlink } from '#lib/utils/actions.ts';
  import { openFileUploadDialog } from '#lib/utils/file-uploader.ts';
  import { getAltText } from '#lib/utils/thumbnail-util.ts';
  import { toTimelineAsset } from '#lib/utils/timeline-util.ts';
  import { ActionButton, Button, CommandPaletteDefaultProvider, ImageCarousel } from '@immich/ui';
  import { mdiDotsVertical } from '@mdi/js';
  import { DateTime } from 'luxon';
  import { t } from 'svelte-i18n';

  interface Props {
    mediaType?: 'image' | 'video';
    showMemories?: boolean;
    emptyText?: string;
  }

  let { mediaType = undefined, showMemories = true, emptyText = undefined }: Props = $props();

  let timelineManager = $state<TimelineManager>() as TimelineManager;
  const albumsQuery = createQuery(() => getAllAlbumsQuery());
  const availableAlbums = $derived(albumsQuery.data ?? []);
  const resolvedFilter = $derived(timelineFilterManager.resolve(availableAlbums, mediaType));
  const options = $derived(resolvedFilter.options);

  let selectedAssets = $derived(assetMultiSelectManager.assets);
  let isLinkActionAvailable = $derived.by(() => {
    const isLivePhoto = selectedAssets.length === 1 && !!selectedAssets[0].livePhotoVideoId;
    const isLivePhotoCandidate =
      selectedAssets.length === 2 &&
      selectedAssets.some((asset) => asset.isImage) &&
      selectedAssets.some((asset) => asset.isVideo);

    return assetMultiSelectManager.isAllUserOwned && (isLivePhoto || isLivePhotoCandidate);
  });

  const handleLink: OnLink = ({ still, motion }) => {
    timelineManager.removeAssets([motion.id]);
    timelineManager.upsertAssets([still]);
  };

  const handleUnlink: OnUnlink = ({ still, motion }) => {
    timelineManager.upsertAssets([motion]);
    timelineManager.upsertAssets([still]);
  };

  const handleSetVisibility = (assetIds: string[]) => {
    timelineManager.removeAssets(assetIds);
    assetMultiSelectManager.clear();
  };

  const memoryLaneFilters = { $for: DateTime.now().toISODate() };
  memoryManager.setFilters(memoryLaneFilters);
  const memoryLane = createQuery(() => searchMemoriesQuery(memoryLaneFilters));

  const items = $derived(
    (memoryLane.data ?? [])
      .filter((memory) => memory.assets.length > 0)
      .map((memory) => ({
        id: memory.id,
        title: $memoryLaneTitle(memory),
        href: Route.viewMemory({ id: memory.id, assetId: memory.assets[0].id }),
        alt: $t('memory_lane_title', { values: { title: $getAltText(toTimelineAsset(memory.assets[0])) } }),
        src: getAssetMediaUrl({ id: memory.assets[0].id }),
        type: memory.type,
      })),
  );
</script>

<UserPageLayout hideNavbar={assetMultiSelectManager.selectionActive} scrollbar={false}>
  {#if resolvedFilter.isEmptySelection}
    <TimelineFolderFilter albums={availableAlbums} />
    <div class="mt-16 flex flex-col items-center justify-center gap-4 px-4 text-center">
      <p class="text-base text-gray-600 dark:text-immich-dark-fg">{$t('lumen_timeline_filter_empty')}</p>
      <Button size="small" onclick={() => timelineFilterManager.reset()}>
        {$t('lumen_timeline_filter_reset')}
      </Button>
    </div>
  {:else}
    <Timeline
      enableRouting={true}
      bind:timelineManager
      {options}
      assetInteraction={assetMultiSelectManager}
      withStacked
    >
      <TimelineFolderFilter albums={availableAlbums} />
      {#if showMemories && authManager.preferences.memories.enabled && !lumenUiStore.isCinema}
        <ImageCarousel {items}>
          {#snippet child(item)}
            <MemoryCard {item} />
          {/snippet}
        </ImageCarousel>
      {/if}
      {#snippet empty()}
        <EmptyPlaceholder
          text={emptyText ?? $t('no_assets_message')}
          onClick={() => openFileUploadDialog()}
          class="mx-auto mt-10"
        />
      {/snippet}
    </Timeline>
  {/if}
</UserPageLayout>

{#if assetMultiSelectManager.selectionActive}
  <AssetSelectControlBar>
    {const Actions = $derived(getAssetBulkActions($t))}
    {const StackActions = $derived(getStackBulkActions($t))}
    <CommandPaletteDefaultProvider name={$t('assets')} actions={Object.values(Actions)} />

    <ActionButton action={Actions.CreateSharedLink} />
    <SelectAllAction {timelineManager} assetInteraction={assetMultiSelectManager} />
    <ActionButton action={Actions.AddToAlbum} />

    {#if assetMultiSelectManager.isAllUserOwned}
      <ActionButton action={Actions.Favorite} />
      <ActionButton action={Actions.Unfavorite} />

      <ButtonContextMenu icon={mdiDotsVertical} title={$t('menu')}>
        <DownloadAction menuItem />
        <ActionMenuItem action={StackActions.Stack} />
        <ActionMenuItem action={StackActions.Unstack} />
        {#if isLinkActionAvailable}
          <LinkLivePhotoAction
            menuItem
            unlink={assetMultiSelectManager.assets.length === 1}
            onLink={handleLink}
            onUnlink={handleUnlink}
          />
        {/if}
        <ActionMenuItem action={Actions.ChangeDate} />
        <ActionMenuItem action={Actions.ChangeDescription} />
        <ActionMenuItem action={Actions.ChangeLocation} />
        <ActionMenuItem action={Actions.Archive} />
        <ActionMenuItem action={Actions.Unarchive} />
        <ActionMenuItem action={Actions.Tag} />
        <DeleteAssetsAction
          menuItem
          onAssetDelete={(assetIds) => timelineManager.removeAssets(assetIds)}
          onUndoDelete={(assets) => timelineManager.upsertAssets(assets)}
        />
        <SetVisibilityAction menuItem onVisibilitySet={handleSetVisibility} />
        <hr />
        <ActionMenuItem action={Actions.RegenerateThumbnailJob} />
        <ActionMenuItem action={Actions.RefreshMetadataJob} />
        <ActionMenuItem action={Actions.TranscodeVideoJob} />
      </ButtonContextMenu>
    {:else}
      <DownloadAction />
    {/if}
  </AssetSelectControlBar>
{/if}
