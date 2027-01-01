<script lang="ts" module>
  export const headerId = 'user-page-header';
</script>

<script lang="ts">
  import NavigationBar from '#lib/components/shared-components/navigation-bar/NavigationBar.svelte';
  import UserSidebar from '#lib/components/shared-components/side-bar/UserSidebar.svelte';
  import { PERSISTENT_SHELL_CONTEXT, userLayoutStore } from '#lib/stores/user-layout.svelte.ts';
  import type { HeaderButtonActionItem } from '#lib/types.ts';
  import { openFileUploadDialog } from '#lib/utils/file-uploader.ts';
  import { Button, ContextMenuButton, HStack, isMenuItemType, type MenuItemType } from '@immich/ui';
  import { getContext, type Snippet } from 'svelte';
  import { t } from 'svelte-i18n';

  interface Props {
    hideNavbar?: boolean;
    title?: string | undefined;
    description?: string | undefined;
    scrollbar?: boolean;
    actions?: Array<HeaderButtonActionItem | MenuItemType>;
    sidebar?: Snippet;
    buttons?: Snippet;
    children?: Snippet;
  }

  let {
    hideNavbar = false,
    title = undefined,
    description = undefined,
    scrollbar = true,
    actions = [],
    sidebar,
    buttons,
    children,
    ...rest
  }: Props = $props();

  const getHasPersistentShell = getContext<(() => boolean) | undefined>(PERSISTENT_SHELL_CONTEXT);
  const usePersistentShell = $derived(getHasPersistentShell?.() ?? false);

  $effect(() => {
    if (!usePersistentShell) {
      return;
    }

    userLayoutStore.hideNavbar = hideNavbar;
    userLayoutStore.customSidebar = sidebar;

    return () => {
      userLayoutStore.hideNavbar = false;
      userLayoutStore.customSidebar = undefined;
    };
  });

  const enabledActions = $derived(
    actions
      .filter((action): action is HeaderButtonActionItem => !isMenuItemType(action))
      .filter((action) => action.$if?.() ?? true),
  );

  let scrollbarClass = $derived(scrollbar ? 'immich-scrollbar' : 'scrollbar-hidden');
  let hasTitleClass = $derived(title ? 'top-16 h-[calc(100%-(--spacing(16)))]' : 'top-0 h-full');
</script>

{#snippet pageContent()}
  <div class="{scrollbarClass} absolute {hasTitleClass} w-full overflow-y-auto p-2" {...rest}>
    {@render children?.()}
  </div>

  {#if title || buttons}
    <div
      class="lumen-page-subheader absolute flex h-16 w-full place-items-center justify-between gap-4 border-b px-4 py-2 text-dark"
    >
      <div class="flex shrink-0 items-center gap-2">
        {#if title}
          <div class="pe-8 outline-none" tabindex="-1" id={headerId}>{title}</div>
        {/if}
        {#if description}
          <p class="text-sm text-gray-400 dark:text-gray-600">{description}</p>
        {/if}
      </div>

      {@render buttons?.()}

      {#if enabledActions.length > 0}
        <div class="hidden md:block">
          <HStack gap={0}>
            {#each enabledActions as action, i (i)}
              <Button
                variant="ghost"
                size="small"
                color={action.color ?? 'secondary'}
                leadingIcon={action.icon}
                onclick={(event: MouseEvent) => action.onAction({ event, action })}
                title={action.data?.title}
              >
                {action.title}
              </Button>
            {/each}
          </HStack>
        </div>

        <ContextMenuButton aria-label={$t('open')} items={actions} class="md:hidden" />
      {/if}
    </div>
  {/if}
{/snippet}

{#if usePersistentShell}
  {@render pageContent()}
{:else}
  <header>
    {#if !hideNavbar}
      <NavigationBar onUploadClick={() => openFileUploadDialog()} />
    {/if}
  </header>
  <div
    tabindex="-1"
    class="relative z-0 grid grid-cols-[--spacing(0)_auto] overflow-hidden sidebar:grid-cols-[--spacing(64)_auto]
      {hideNavbar
      ? 'h-dvh'
      : 'h-[calc(100dvh-var(--navbar-height)-var(--safe-area-top))] max-md:h-[calc(100dvh-var(--navbar-height-md)-var(--safe-area-top))]'}
      {hideNavbar ? 'pt-[calc(var(--navbar-height)+var(--safe-area-top))]' : ''}
      {hideNavbar ? 'max-md:pt-[calc(var(--navbar-height-md)+var(--safe-area-top))]' : ''}"
  >
    {#if sidebar}
      {@render sidebar()}
    {:else}
      <UserSidebar />
    {/if}

    <main class="relative">
      {@render pageContent()}
    </main>
  </div>
{/if}
