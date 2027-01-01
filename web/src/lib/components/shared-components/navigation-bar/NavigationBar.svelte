<script lang="ts" module>
  export const menuButtonId = 'top-menu-button';
</script>

<script lang="ts">
  import { clickOutside } from '#lib/actions/click-outside.ts';
  import Logo from '#lib/components/shared-components/LumenLogo.svelte';
  import NotificationPanel from '#lib/components/shared-components/navigation-bar/NotificationPanel.svelte';
  import SearchBar from '#lib/components/shared-components/search-bar/SearchBar.svelte';
  import SkipLink from '#lib/elements/SkipLink.svelte';
  import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { folderSyncManager } from '#lib/managers/folder-sync-manager.svelte.ts';
  import FolderSyncModal from '#lib/modals/FolderSyncModal.svelte';
  import { createQuery } from '#lib/queries/client.ts';
  import { getNotificationsQuery } from '#lib/queries/notification.query.ts';
  import { Route } from '#lib/route.ts';
  import { getGlobalActions } from '#lib/services/app.service.ts';
  import { lumenUiStore } from '#lib/stores/lumen-ui.svelte.ts';
  import { mediaQueryManager } from '#lib/stores/media-query-manager.svelte.ts';
  import { sidebarStore } from '#lib/stores/sidebar.svelte.ts';
  import { SlideshowState, slideshowStore } from '#lib/stores/slideshow.store.ts';
  import { handlePromiseError } from '#lib/utils.ts';
  import { navigate } from '#lib/utils/navigation.ts';
  import { ActionButton, Button, Icon, IconButton, modalManager, toastManager } from '@immich/ui';
  import {
    mdiBellBadge,
    mdiBellOutline,
    mdiCameraIris,
    mdiFolderSyncOutline,
    mdiFullscreen,
    mdiInformationOutline,
    mdiLoading,
    mdiMenu,
    mdiPlay,
    mdiTrayArrowUp,
  } from '@mdi/js';
  import { t } from 'svelte-i18n';
  import { fade } from 'svelte/transition';
  import { page } from '$app/state';
  import ThemeButton from '../ThemeButton.svelte';
  import UserAvatar from '../UserAvatar.svelte';
  import AccountInfoPanel from './AccountInfoPanel.svelte';

  type Props = {
    onUploadClick?: () => void;
    // TODO: remove once this is only used in <AppShellHeader>
    noBorder?: boolean;
  };

  let { onUploadClick, noBorder = false }: Props = $props();

  let shouldShowAccountInfoPanel = $state(false);
  let shouldShowNotificationPanel = $state(false);
  let innerWidth: number = $state(0);
  const query = createQuery(getNotificationsQuery);
  const unreadCount = $derived(query.data?.length ?? 0);
  const hasUnreadNotifications = $derived(unreadCount > 0);

  const { Cast } = $derived(getGlobalActions($t));

  const handleCinemaSlideshow = async () => {
    const startId =
      assetMultiSelectManager.assets[0]?.id ??
      lumenUiStore.hoveredAssetId ??
      lumenUiStore.lastInspectedAssetId ??
      document.querySelector<HTMLElement>('[data-asset]')?.dataset.asset;

    if (!startId) {
      toastManager.info($t('lumen_no_slideshow_assets'));
      return;
    }

    const supportsCurrentViewer = Boolean(page.route.id?.endsWith('/[[assetId=id]]'));
    if (supportsCurrentViewer) {
      await navigate({ targetRoute: 'current', assetId: startId });
    } else {
      await navigate({ targetRoute: `${Route.all()}/photos/${startId}` });
    }
    slideshowStore.slideshowState.set(SlideshowState.PlaySlideshow);
  };
</script>

<svelte:window bind:innerWidth />

<nav
  id="dashboard-navbar"
  class="h-[calc(var(--navbar-height)+var(--safe-area-top))] w-full max-w-full overflow-x-clip pt-(--safe-area-top) text-sm max-md:h-[calc(var(--navbar-height-md)+var(--safe-area-top))]"
>
  <SkipLink text={$t('skip_to_content')} />
  <div
    class="grid size-full items-center py-1.5 {lumenUiStore.isStudio && lumenUiStore.studioSidebarOpen
      ? 'grid-cols-[auto_1fr] sidebar:grid-cols-[16rem_1fr]'
      : 'grid-cols-[auto_1fr] sidebar:grid-cols-[12.5rem_1fr]'} {noBorder ? '' : 'border-b'}"
  >
    <div class="ms-2 me-2 flex flex-row items-center gap-1 sm:ms-3 sm:me-4 sm:gap-2">
      <IconButton
        id={menuButtonId}
        shape="round"
        color="secondary"
        variant="ghost"
        size="medium"
        class="shrink-0"
        aria-label={$t('main_menu')}
        title={$t('lumen_toggle_sidebar')}
        icon={mdiMenu}
        onclick={() => {
          if (mediaQueryManager.isFullSidebar) {
            lumenUiStore.toggleDesktopSidebar();
          } else {
            sidebarStore.toggle();
          }
        }}
        onmousedown={(event: MouseEvent) => {
          if (sidebarStore.isOpen) {
            // stops event from reaching the default handler when clicking outside of the sidebar
            event.stopPropagation();
          }
        }}
      />
      <a data-sveltekit-preload-data="hover" href={Route.all()} class="shrink-0">
        <Logo variant="inline" size="small" class="max-md:h-9" />
      </a>
    </div>
    <div class="flex min-w-0 items-center justify-between gap-2 pe-2 sm:gap-4 sm:pe-6">
      <div class="hidden w-full flex-1 sm:block tall:ps-0">
        <SearchBar grayTheme={true} />
      </div>

      <section class="flex w-full min-w-0 place-items-center justify-end gap-0.5 sm:w-auto md:gap-2">
        {#if !page.url.pathname.includes('/admin') && folderSyncManager.isSyncing}
          <button
            type="button"
            onclick={() => handlePromiseError(modalManager.show(FolderSyncModal, {}))}
            title={folderSyncManager.progressMessage || $t('folder_sync_title')}
            class="inline-flex items-center gap-1.5 rounded-lg border border-immich-primary/35 bg-immich-primary/10 px-2.5 py-1.5 text-xs font-medium text-immich-primary transition hover:bg-immich-primary/15 dark:border-immich-dark-primary/40 dark:bg-immich-dark-primary/15 dark:text-immich-dark-primary dark:hover:bg-immich-dark-primary/20"
          >
            <Icon icon={mdiLoading} size="15" spin />
            <span class="tabular-nums">{folderSyncManager.uploadPercent}%</span>
          </button>
        {/if}

        {#if !page.url.pathname.includes('/admin')}
          {#key lumenUiStore.isCinema}
            <div in:fade={{ duration: 220 }} class="flex items-center">
              {#if lumenUiStore.isCinema}
                <Button
                  leadingIcon={mdiPlay}
                  onclick={() => handlePromiseError(handleCinemaSlideshow())}
                  class="hidden lg:flex"
                  variant="ghost"
                  size="medium"
                  color="secondary"
                >
                  {$t('slideshow')}
                </Button>
                <IconButton
                  color="secondary"
                  shape="round"
                  variant="ghost"
                  size="medium"
                  onclick={() => handlePromiseError(handleCinemaSlideshow())}
                  title={$t('slideshow')}
                  aria-label={$t('slideshow')}
                  icon={mdiPlay}
                  class="lg:hidden"
                />
              {:else if onUploadClick}
                <Button
                  leadingIcon={mdiTrayArrowUp}
                  onclick={onUploadClick}
                  class="hidden lg:flex"
                  variant="ghost"
                  size="medium"
                  color="secondary"
                >
                  {$t('upload')}
                </Button>
                <IconButton
                  color="secondary"
                  shape="round"
                  variant="ghost"
                  size="medium"
                  onclick={onUploadClick}
                  title={$t('upload')}
                  aria-label={$t('upload')}
                  icon={mdiTrayArrowUp}
                  class="lg:hidden"
                />
                <Button
                  leadingIcon={mdiFolderSyncOutline}
                  onclick={() => handlePromiseError(modalManager.show(FolderSyncModal, {}))}
                  class="hidden lg:flex"
                  variant="ghost"
                  size="medium"
                  color="secondary"
                >
                  {$t('folders')}
                </Button>
                <IconButton
                  color="secondary"
                  shape="round"
                  variant="ghost"
                  size="medium"
                  onclick={() => handlePromiseError(modalManager.show(FolderSyncModal, {}))}
                  title={$t('folder_sync_title')}
                  aria-label={$t('folder_sync_title')}
                  icon={mdiFolderSyncOutline}
                  class="lg:hidden"
                />
              {/if}
            </div>
          {/key}
        {/if}

        {#if !page.url.pathname.includes('/admin')}
          <button
            type="button"
            onclick={() => lumenUiStore.toggleMode()}
            title={lumenUiStore.isCinema ? $t('lumen_switch_to_studio') : $t('lumen_switch_to_cinema')}
            class="hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition sm:inline-flex {lumenUiStore.isCinema
              ? 'border-zinc-700 bg-zinc-900 text-zinc-100 hover:bg-zinc-800'
              : 'border-gray-300 bg-gray-100 text-neutral-800 hover:bg-gray-200 dark:border-[#2a2e34] dark:bg-[#1e2126] dark:text-immich-dark-primary dark:hover:bg-[#262a30]'}"
          >
            <Icon icon={lumenUiStore.isCinema ? mdiFullscreen : mdiCameraIris} size="15" />
            <span>{lumenUiStore.isCinema ? 'Cinema' : 'Studio'}</span>
          </button>

          <IconButton
            shape="round"
            color={lumenUiStore.isCinema ? 'primary' : 'secondary'}
            variant="ghost"
            size="medium"
            icon={lumenUiStore.isCinema ? mdiFullscreen : mdiCameraIris}
            title={lumenUiStore.isCinema ? $t('lumen_switch_to_studio') : $t('lumen_switch_to_cinema')}
            aria-label={lumenUiStore.isCinema ? $t('lumen_switch_to_studio') : $t('lumen_switch_to_cinema')}
            class="sm:hidden"
            onclick={() => lumenUiStore.toggleMode()}
          />

          <IconButton
            shape="round"
            color={lumenUiStore.inspectorOpen ? 'primary' : 'secondary'}
            variant="ghost"
            size="medium"
            icon={mdiInformationOutline}
            title={lumenUiStore.inspectorOpen ? $t('lumen_hide_inspector') : $t('lumen_show_inspector')}
            aria-label={$t('lumen_toggle_inspector')}
            class="hidden xl:inline-flex"
            onclick={() => lumenUiStore.toggleInspector()}
          />
        {/if}

        <ThemeButton />

        <div
          {@attach clickOutside({
            onOutclick: () => (shouldShowNotificationPanel = false),
            onEscape: () => (shouldShowNotificationPanel = false),
          })}
        >
          <div class="relative">
            <IconButton
              shape="round"
              color={hasUnreadNotifications ? 'primary' : 'secondary'}
              variant="ghost"
              size="medium"
              icon={hasUnreadNotifications ? mdiBellBadge : mdiBellOutline}
              onclick={() => (shouldShowNotificationPanel = !shouldShowNotificationPanel)}
              aria-label={$t('notifications')}
            />

            {#if hasUnreadNotifications}
              <div
                class="pointer-events-none absolute top-0 right-1 flex size-5 items-center justify-center rounded-full border bg-primary text-[10px] font-bold text-light"
              >
                {unreadCount}
              </div>
            {/if}
          </div>

          {#if shouldShowNotificationPanel}
            <NotificationPanel />
          {/if}
        </div>

        <ActionButton action={Cast} />

        <div
          {@attach clickOutside({
            onOutclick: () => (shouldShowAccountInfoPanel = false),
            onEscape: () => (shouldShowAccountInfoPanel = false),
          })}
        >
          <button
            type="button"
            class="flex ps-2"
            onclick={() => (shouldShowAccountInfoPanel = !shouldShowAccountInfoPanel)}
            title="{authManager.user.name} ({authManager.user.email})"
          >
            {#key authManager.user}
              <UserAvatar user={authManager.user} size="md" noTitle interactive />
            {/key}
          </button>

          {#if shouldShowAccountInfoPanel}
            <AccountInfoPanel onClose={() => (shouldShowAccountInfoPanel = false)} />
          {/if}
        </div>
      </section>
    </div>
  </div>
</nav>
