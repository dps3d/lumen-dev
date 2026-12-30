<script lang="ts">
  import { scrollMemory } from '#lib/actions/scroll-memory.svelte.ts';
  import AlbumsList from '#lib/components/album-page/AlbumsList.svelte';
  import PcClipsFolderCard from '#lib/components/album-page/PcClipsFolderCard.svelte';
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import EmptyPlaceholder from '#lib/components/shared-components/EmptyPlaceholder.svelte';
  import GroupTab from '#lib/elements/GroupTab.svelte';
  import SearchBar from '#lib/elements/SearchBar.svelte';
  import { getAllAlbumsQuery } from '#lib/queries/album.query.ts';
  import { createPreloadedQuery } from '#lib/queries/client.ts';
  import { Route } from '#lib/route.ts';
  import { AlbumFilter, AlbumGroupBy, albumViewSettings } from '#lib/stores/preferences.store.ts';
  import { createAlbumAndRedirect } from '#lib/utils/album-utils.ts';
  import { isPcClipAlbum } from '#lib/utils/lumen-albums.ts';
  import { normalizeSearchString } from '#lib/utils/string-utils.ts';
  import { Icon } from '@immich/ui';
  import { mdiArrowLeft } from '@mdi/js';
  import { t } from 'svelte-i18n';
  import { page } from '$app/state';
  import type { PageData } from './$types';
  import AlbumsControls from './AlbumsControls.svelte';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  const queries = {
    ownedAlbums: createPreloadedQuery(() => getAllAlbumsQuery({ isOwned: true })),
    sharedAlbums: createPreloadedQuery(() => getAllAlbumsQuery({ isShared: true })),
  };

  let searchQuery = $state('');
  let albumGroups: string[] = $state([]);

  const isPcClipsView = $derived(page.url.searchParams.get('collection') === 'pc-clips');
  const pcClipAlbums = $derived(queries.ownedAlbums.data.filter((album) => isPcClipAlbum(album)));
  const regularOwnedAlbums = $derived(queries.ownedAlbums.data.filter((album) => !isPcClipAlbum(album)));
  const normalizedSearchQuery = $derived(normalizeSearchString(searchQuery));
  const pcClipsFolderMatchesSearch = $derived(
    !normalizedSearchQuery ||
      normalizeSearchString($t('lumen_pc_clips_folder')).includes(normalizedSearchQuery) ||
      pcClipAlbums.some(
        (album) =>
          normalizeSearchString(album.albumName).includes(normalizedSearchQuery) ||
          normalizeSearchString(album.description).includes(normalizedSearchQuery),
      ),
  );
  const showPcClipsFolder = $derived(
    !isPcClipsView &&
      pcClipAlbums.length > 0 &&
      $albumViewSettings.filter !== AlbumFilter.Shared &&
      pcClipsFolderMatchesSearch,
  );
  const pcClipsViewSettings = $derived({
    ...$albumViewSettings,
    filter: AlbumFilter.Owned,
    groupBy: AlbumGroupBy.None,
  });
  const hasRegularAlbums = $derived(regularOwnedAlbums.length > 0 || queries.sharedAlbums.data.length > 0);
  const pageTitle = $derived(isPcClipsView ? $t('lumen_pc_clips_folder') : data.meta.title);
</script>

<UserPageLayout title={pageTitle} {@attach scrollMemory({ routeStartsWith: Route.albums() })}>
  {#snippet buttons()}
    <div class="flex flex-1 place-items-center justify-end gap-2">
      {#if isPcClipsView}
        <a
          href={Route.albums()}
          class="me-auto inline-flex items-center gap-1.5 rounded-full border border-gray-200 px-3 py-1.5 text-sm font-medium text-black transition-colors hover:bg-gray-100 dark:border-immich-dark-gray dark:text-white dark:hover:bg-immich-dark-gray"
        >
          <Icon icon={mdiArrowLeft} size="18" />
          <span>{$t('lumen_back_to_albums')}</span>
        </a>
      {/if}
      <AlbumsControls {albumGroups} bind:searchQuery />
    </div>
  {/snippet}

  <div class="xl:hidden">
    {#if !isPcClipsView}
      <div class="h-14 w-fit py-2 dark:text-immich-dark-fg">
        <GroupTab
          label={$t('show_albums')}
          filters={Object.keys(AlbumFilter)}
          selected={$albumViewSettings.filter}
          onSelect={(selected) => ($albumViewSettings.filter = selected)}
        />
      </div>
    {/if}
    <div class="w-full">
      <SearchBar placeholder={$t('search_albums')} bind:name={searchQuery} showLoadingSpinner={false} />
    </div>
  </div>

  {#if isPcClipsView}
    <AlbumsList
      ownedAlbums={pcClipAlbums}
      sharedAlbums={[]}
      userSettings={pcClipsViewSettings}
      showDateRange={false}
      allowEdit
      {searchQuery}
      bind:albumGroupIds={albumGroups}
    >
      {#snippet empty()}
        <EmptyPlaceholder text={$t('lumen_pc_clips_empty')} class="mx-auto mt-10" />
      {/snippet}
    </AlbumsList>
  {:else}
    {#if showPcClipsFolder}
      <section class="mb-6">
        <div class="grid grid-auto-fill-56 gap-y-4">
          <PcClipsFolderCard albums={pcClipAlbums} href={Route.albumsPcClips()} />
        </div>
      </section>
    {/if}

    {#if hasRegularAlbums || !showPcClipsFolder}
      <AlbumsList
        ownedAlbums={regularOwnedAlbums}
        sharedAlbums={queries.sharedAlbums.data}
        userSettings={$albumViewSettings}
        allowEdit
        {searchQuery}
        bind:albumGroupIds={albumGroups}
      >
        {#snippet empty()}
          <EmptyPlaceholder
            text={$t('no_albums_message')}
            onClick={() => createAlbumAndRedirect()}
            class="mx-auto mt-10"
          />
        {/snippet}
      </AlbumsList>
    {/if}
  {/if}
</UserPageLayout>
