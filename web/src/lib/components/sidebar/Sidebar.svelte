<script lang="ts">
  import { clickOutside } from '#lib/actions/click-outside.ts';
  import { focusTrap } from '#lib/actions/focus-trap.ts';
  import { menuButtonId } from '#lib/components/shared-components/navigation-bar/NavigationBar.svelte';
  import { lumenUiStore } from '#lib/stores/lumen-ui.svelte.ts';
  import { mediaQueryManager } from '#lib/stores/media-query-manager.svelte.ts';
  import { sidebarStore } from '#lib/stores/sidebar.svelte.ts';
  import { onMount, untrack, type Snippet } from 'svelte';
  import { page } from '$app/state';

  interface Props {
    ariaLabel?: string;
    children?: Snippet;
  }

  let { ariaLabel, children }: Props = $props();

  const isDesktop = $derived(mediaQueryManager.isFullSidebar);
  const showStudioSidebar = $derived(isDesktop && lumenUiStore.isStudio && lumenUiStore.studioSidebarOpen);
  const showCinemaOverlay = $derived(isDesktop && lumenUiStore.isCinema && lumenUiStore.cinemaSidebarOpen);
  const isMobileExpanded = $derived(!isDesktop && sidebarStore.isOpen);

  const isHidden = $derived(!showStudioSidebar && !showCinemaOverlay && !isMobileExpanded);
  const isOverlayExpanded = $derived(isMobileExpanded || showCinemaOverlay);

  onMount(() => {
    closeSidebar();
  });

  $effect(() => {
    void page.url.pathname;
    untrack(() => closeSidebar());
  });

  const closeSidebar = () => {
    if (showCinemaOverlay) {
      lumenUiStore.cinemaSidebarOpen = false;
      return;
    }
    if (!isMobileExpanded) {
      return;
    }
    sidebarStore.reset();
    if (isHidden) {
      document.querySelector<HTMLButtonElement>(`#${menuButtonId}`)?.focus();
    }
  };

  const desktopWidth = $derived.by(() => {
    if (!isDesktop) {
      return undefined;
    }
    return showStudioSidebar || showCinemaOverlay ? '16rem' : '0px';
  });
</script>

<nav
  id="sidebar"
  aria-label={ariaLabel}
  data-sveltekit-preload-data="hover"
  tabindex="-1"
  style:width={desktopWidth}
  class="relative z-30 w-0 immich-scrollbar overflow-x-hidden overflow-y-auto bg-light pt-6 transition-[width] duration-200"
  class:border-r={isOverlayExpanded || showStudioSidebar}
  class:shadow-2xl={isOverlayExpanded}
  class:dark:border-e-immich-dark-gray={isOverlayExpanded}
  class:w-[min(100vw,16rem)]={isMobileExpanded}
  data-testid="sidebar-parent"
  inert={isHidden}
  {@attach clickOutside({
    onOutclick: isOverlayExpanded ? closeSidebar : () => {},
    onEscape: isOverlayExpanded ? closeSidebar : undefined,
  })}
  {@attach focusTrap({ active: isMobileExpanded })}
>
  <div class="flex h-max min-h-full flex-col gap-1 pe-6 pb-[calc(var(--mobile-bottom-nav-height)+1rem)] sidebar:pb-0">
    {@render children?.()}
  </div>
</nav>
