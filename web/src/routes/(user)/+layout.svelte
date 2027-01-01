<script lang="ts">
  import PhotoInspectorPanel from '#lib/components/shared-components/PhotoInspectorPanel.svelte';
  import MobileBottomNav from '#lib/components/shared-components/navigation-bar/MobileBottomNav.svelte';
  import NavigationBar from '#lib/components/shared-components/navigation-bar/NavigationBar.svelte';
  import UserSidebar from '#lib/components/shared-components/side-bar/UserSidebar.svelte';
  import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { getAllAlbumsQuery } from '#lib/queries/album.query.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { getAssetsByCityQuery } from '#lib/queries/search.query.ts';
  import { lumenUiStore } from '#lib/stores/lumen-ui.svelte.ts';
  import { PERSISTENT_SHELL_CONTEXT, userLayoutStore } from '#lib/stores/user-layout.svelte.ts';
  import { openFileUploadDialog } from '#lib/utils/file-uploader.ts';
  import { Icon } from '@immich/ui';
  import { mdiCameraIris, mdiFullscreen } from '@mdi/js';
  import { onMount, setContext, type Snippet } from 'svelte';
  import { fade } from 'svelte/transition';
  import { page } from '$app/state';
  import DragAndDropUploadOverlay from './DragAndDropUploadOverlay.svelte';

  const NON_SHELL_ROUTE_PREFIXES = [
    '/(user)/memories/[id]',
    '/(user)/share/[key]',
    '/(user)/s/[slug]',
    '/(user)/workflows/[workflowId]',
  ];

  const INSPECTOR_ROUTE_PREFIXES = [
    '/(user)/all',
    '/(user)/photos',
    '/(user)/videos',
    '/(user)/favorites',
    '/(user)/archive',
    '/(user)/trash',
    '/(user)/recently-added',
    '/(user)/folders',
    '/(user)/tags',
    '/(user)/locked',
  ];

  interface Props {
    children?: Snippet;
  }

  let { children }: Props = $props();

  let cinemaHeaderHidden = $state(false);
  let lastScrollTop = 0;
  let lastScrollTarget: HTMLElement | null = null;

  const hasPersistentShell = $derived(
    Boolean(page.route.id) && NON_SHELL_ROUTE_PREFIXES.every((prefix) => !page.route.id?.startsWith(prefix)),
  );

  const supportsInspector = $derived(
    Boolean(page.route.id) && INSPECTOR_ROUTE_PREFIXES.some((prefix) => page.route.id?.startsWith(prefix)),
  );

  const showInspector = $derived(lumenUiStore.inspectorOpen && supportsInspector);

  // In Studio mode, open sidebar reserves a 16rem grid column; in Cinema mode, sidebar floats as an overlay without shifting photos!
  const reserveSidebarColumn = $derived(lumenUiStore.isStudio && lumenUiStore.studioSidebarOpen);

  const isHeaderAutoHidden = $derived(
    lumenUiStore.isCinema && cinemaHeaderHidden && !lumenUiStore.cinemaSidebarOpen && !userLayoutStore.hideNavbar,
  );

  setContext(PERSISTENT_SHELL_CONTEXT, () => hasPersistentShell);

  $effect(() => {
    if (!lumenUiStore.isCinema) {
      cinemaHeaderHidden = false;
    }
  });

  $effect(() => {
    void page.url.pathname;
    cinemaHeaderHidden = false;
    lastScrollTop = 0;
    lastScrollTarget = null;
  });

  onMount(() => {
    const handleCaptureScroll = (event: Event) => {
      if (!lumenUiStore.isCinema || lumenUiStore.cinemaSidebarOpen || assetViewerManager.isViewing) {
        return;
      }
      const target = event.target;
      if (!(target instanceof HTMLElement)) {
        return;
      }
      // Ignore tiny scrollable dropdowns/sidebars
      if (target.closest('#sidebar') || target.closest('[aria-label="Photo Inspector"]')) {
        return;
      }

      const currentTop = target.scrollTop;
      if (target !== lastScrollTarget) {
        lastScrollTarget = target;
        lastScrollTop = currentTop;
        return;
      }
      const delta = currentTop - lastScrollTop;

      if (currentTop <= 16 || delta < -6) {
        cinemaHeaderHidden = false;
      } else if (currentTop > 36 && delta > 8) {
        cinemaHeaderHidden = true;
      }

      lastScrollTop = currentTop;
    };

    document.addEventListener('scroll', handleCaptureScroll, { capture: true, passive: true });

    // Background warm-up for Albums and Places after initial timeline settles
    const prefetchTimer = setTimeout(() => {
      if (!authManager.authenticated) {
        return;
      }
      void queryClient.prefetchQuery(getAllAlbumsQuery({ isOwned: true })).catch(() => {});
      void queryClient.prefetchQuery(getAllAlbumsQuery({ isShared: true })).catch(() => {});
      void queryClient.prefetchQuery(getAssetsByCityQuery()).catch(() => {});
    }, 2500);

    return () => {
      clearTimeout(prefetchTimer);
      document.removeEventListener('scroll', handleCaptureScroll, true);
    };
  });

  const onWindowMouseMove = (event: MouseEvent) => {
    if (isHeaderAutoHidden && event.clientY <= 24) {
      cinemaHeaderHidden = false;
    }
  };

  const onWindowKeyDown = (event: KeyboardEvent) => {
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.code === 'KeyM') {
      event.preventDefault();
      lumenUiStore.toggleMode();
    }
  };

  // $page.data.asset is loaded by route specific +page.ts loaders if that
  // route contains the assetId path.
  $effect.pre(() => {
    if (page.data.asset) {
      assetViewerManager.setAsset(page.data.asset);
    } else {
      assetViewerManager.showAssetViewer(false);
    }
    const asset = page.url.searchParams.get('at');
    assetViewerManager.gridScrollTarget = { at: asset };
  });
  const keepBackgroundVisible = $derived(
    assetViewerManager.isViewing && lumenUiStore.isStudio && lumenUiStore.popupViewerEnabled,
  );
</script>

<svelte:window onkeydown={onWindowKeyDown} onmousemove={onWindowMouseMove} />

<div
  class:display-none={assetViewerManager.isViewing && !keepBackgroundVisible}
  inert={keepBackgroundVisible ? true : undefined}
>
  {#if hasPersistentShell}
    <header
      class:hidden={userLayoutStore.hideNavbar}
      class="fixed inset-x-0 top-0 z-30 transition-transform duration-300 ease-out {isHeaderAutoHidden
        ? '-translate-y-full'
        : 'translate-y-0'}"
    >
      <NavigationBar onUploadClick={() => openFileUploadDialog()} />
    </header>

    <div
      tabindex="-1"
      class="relative z-0 grid h-dvh overflow-hidden transition-[grid-template-columns,padding-top] duration-280 ease-out
        {reserveSidebarColumn
        ? 'grid-cols-[0px_1fr_auto] sidebar:grid-cols-[16rem_1fr_auto]'
        : 'grid-cols-[0px_1fr_auto]'}
        {isHeaderAutoHidden
        ? 'pt-(--safe-area-top)'
        : 'pt-[calc(var(--navbar-height)+var(--safe-area-top))] max-md:pt-[calc(var(--navbar-height-md)+var(--safe-area-top))]'}"
    >
      {#if userLayoutStore.customSidebar}
        {@render userLayoutStore.customSidebar()}
      {:else}
        <UserSidebar />
      {/if}

      {#if lumenUiStore.isCinema && lumenUiStore.cinemaSidebarOpen}
        <!-- Cinema overlay backdrop so sidebar floats over photos without shifting layout -->
        <div
          transition:fade={{ duration: 160 }}
          aria-hidden="true"
          onclick={() => (lumenUiStore.cinemaSidebarOpen = false)}
          class="fixed inset-0 z-20 hidden bg-black/60 backdrop-blur-xs sidebar:block"
        ></div>
      {/if}

      <main
        class="relative min-w-0 {isHeaderAutoHidden || userLayoutStore.hideNavbar
          ? ''
          : 'pb-(--mobile-bottom-nav-height) sidebar:pb-0'}"
      >
        {@render children?.()}
      </main>

      {#if showInspector}
        <PhotoInspectorPanel />
      {/if}
    </div>

    <MobileBottomNav hidden={isHeaderAutoHidden || userLayoutStore.hideNavbar} />
  {:else}
    {@render children?.()}
  {/if}
</div>

{#if lumenUiStore.transition.active}
  {#key lumenUiStore.transition.seq}
    {const toCinema = $derived(lumenUiStore.transition.target === 'cinema')}
    <div
      aria-hidden="true"
      class="pointer-events-none fixed inset-0 z-50 flex items-center justify-center overflow-hidden"
    >
      <div
        class="lumen-curtain-flash absolute inset-0 {toCinema
          ? 'bg-radial from-transparent via-black/45 to-black/80'
          : 'bg-radial from-emerald-400/18 via-neutral-900/25 to-transparent'}"
      ></div>

      <div
        class="lumen-shutter-ring size-72 rounded-full border-2 {toCinema
          ? 'border-white/70 shadow-[0_0_80px_rgba(255,255,255,0.28)]'
          : 'border-emerald-400/80 shadow-[0_0_80px_rgba(52,211,153,0.38)]'}"
      ></div>

      <div
        class="lumen-pill-pop absolute bottom-10 flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold tracking-wide shadow-2xl backdrop-blur-xl {toCinema
          ? 'border-zinc-700 bg-black/85 text-zinc-100'
          : 'border-emerald-500/40 bg-[#15171a]/90 text-emerald-300'}"
      >
        <Icon icon={toCinema ? mdiFullscreen : mdiCameraIris} size="16" />
        <span>{toCinema ? 'Cinema Mode' : 'Studio Mode'}</span>
      </div>
    </div>
  {/key}
{/if}

<DragAndDropUploadOverlay />

<style>
  :root {
    overscroll-behavior: none;
  }
  .display-none {
    display: none;
  }
</style>
