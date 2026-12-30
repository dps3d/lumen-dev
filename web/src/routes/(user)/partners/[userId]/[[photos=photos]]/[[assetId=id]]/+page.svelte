<script lang="ts">
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import AssetSelectControlBar from '#lib/components/timeline/AssetSelectControlBar.svelte';
  import Timeline from '#lib/components/timeline/Timeline.svelte';
  import DownloadAction from '#lib/components/timeline/actions/DownloadAction.svelte';
  import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { createPreloadedQuery } from '#lib/queries/client.ts';
  import { getUserQuery } from '#lib/queries/user.query.ts';
  import { Route } from '#lib/route.ts';
  import { getAssetBulkActions } from '#lib/services/asset.service.ts';
  import { AssetVisibility } from '@immich/sdk';
  import { ActionButton, CommandPaletteDefaultProvider, IconButton } from '@immich/ui';
  import { mdiArrowLeft } from '@mdi/js';
  import { t } from 'svelte-i18n';
  import { goto } from '$app/navigation';
  import type { PageProps } from './$types';

  let { params }: PageProps = $props();

  const query = createPreloadedQuery(() => getUserQuery(params.userId));
  const partner = $derived(query.data);

  const options = $derived({
    userId: partner.id,
    visibility: AssetVisibility.Timeline,
    withStacked: true,
  });
</script>

<UserPageLayout hideNavbar={assetMultiSelectManager.selectionActive} scrollbar={false}>
  <div class="flex h-full flex-col overflow-hidden">
    {#if !assetMultiSelectManager.selectionActive}
      <div class="lumen-page-subheader flex h-14 shrink-0 items-center gap-2 border-b px-3 sm:px-5">
        <IconButton
          icon={mdiArrowLeft}
          shape="round"
          variant="ghost"
          color="secondary"
          aria-label={$t('go_back')}
          onclick={() => goto(Route.sharing())}
        />
        <p class="truncate text-sm font-medium text-immich-fg dark:text-immich-dark-fg">
          {$t('partner_list_user_photos', { values: { user: partner.name } })}
        </p>
      </div>
    {/if}

    <div class="relative min-h-0 flex-1 overflow-hidden px-2 md:px-6">
      <Timeline enableRouting={true} {options} assetInteraction={assetMultiSelectManager} />
    </div>
  </div>
</UserPageLayout>

{#if assetMultiSelectManager.selectionActive}
  <AssetSelectControlBar>
    {const Actions = $derived(getAssetBulkActions($t))}
    <CommandPaletteDefaultProvider name={$t('assets')} actions={Object.values(Actions)} />

    <ActionButton action={Actions.CreateSharedLink} />
    <ActionButton action={Actions.AddToAlbum} />
    <DownloadAction />
  </AssetSelectControlBar>
{/if}
