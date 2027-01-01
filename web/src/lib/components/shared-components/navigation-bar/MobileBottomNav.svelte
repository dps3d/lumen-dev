<script lang="ts">
  import { Route } from '#lib/route.ts';
  import { lumenUiStore } from '#lib/stores/lumen-ui.svelte.ts';
  import { Icon } from '@immich/ui';
  import {
    mdiImageAlbum,
    mdiImageMultiple,
    mdiImageMultipleOutline,
    mdiMagnify,
    mdiVideo,
    mdiVideoOutline,
    mdiViewGridOutline,
  } from '@mdi/js';
  import { t } from 'svelte-i18n';
  import { page } from '$app/state';

  interface Props {
    hidden?: boolean;
  }

  let { hidden = false }: Props = $props();

  const items = $derived([
    {
      href: Route.all(),
      label: $t('all'),
      icon: mdiViewGridOutline,
      activeIcon: mdiViewGridOutline,
      active: page.url.pathname.startsWith('/all'),
    },
    {
      href: Route.photos(),
      label: $t('photos'),
      icon: mdiImageMultipleOutline,
      activeIcon: mdiImageMultiple,
      active: page.url.pathname.startsWith('/photos'),
    },
    {
      href: Route.videos(),
      label: $t('videos'),
      icon: mdiVideoOutline,
      activeIcon: mdiVideo,
      active: page.url.pathname.startsWith('/videos'),
    },
    {
      href: Route.albums(),
      label: $t('albums'),
      icon: mdiImageAlbum,
      activeIcon: mdiImageAlbum,
      active: page.url.pathname.startsWith('/albums'),
    },
    {
      href: Route.search(),
      label: $t('search'),
      icon: mdiMagnify,
      activeIcon: mdiMagnify,
      active: page.url.pathname.startsWith('/search'),
    },
  ]);
</script>

<nav
  aria-label={$t('primary')}
  data-sveltekit-preload-data="hover"
  class="fixed inset-x-0 bottom-0 z-30 w-full max-w-full overflow-hidden border-t ps-[env(safe-area-inset-left)] pe-[env(safe-area-inset-right)] pb-[max(var(--safe-area-bottom),0.75rem)] backdrop-blur-xl transition-transform duration-300 ease-out sidebar:hidden {hidden
    ? 'translate-y-full'
    : 'translate-y-0'} {lumenUiStore.isCinema
    ? 'border-zinc-900 bg-white/92 dark:bg-black/90'
    : 'border-gray-200 bg-white/92 dark:border-[#262a2f] dark:bg-[#15171a]/92'}"
>
  <div class="grid h-14 w-full grid-cols-5 items-center">
    {#each items as item (item.href)}
      <a
        href={item.href}
        aria-current={item.active ? 'page' : undefined}
        class="flex min-w-0 flex-col items-center justify-center gap-0.5 overflow-hidden px-0.5 py-1 text-[10px] leading-tight font-medium transition-colors {item.active
          ? 'text-immich-primary dark:text-immich-dark-primary'
          : 'text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200'}"
      >
        <Icon icon={item.active ? item.activeIcon : item.icon} size="20" />
        <span class="w-full truncate text-center">{item.label}</span>
      </a>
    {/each}
  </div>
</nav>
