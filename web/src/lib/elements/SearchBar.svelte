<script lang="ts">
  import { IconButton, LoadingSpinner } from '@immich/ui';
  import { mdiClose, mdiMagnify } from '@mdi/js';
  import { t } from 'svelte-i18n';

  interface Props {
    name: string;
    roundedBottom?: boolean;
    showLoadingSpinner: boolean;
    placeholder: string;
    onSearch?: (options: { force?: boolean }) => void;
    onReset?: () => void;
  }

  let {
    name = $bindable(),
    roundedBottom = true,
    showLoadingSpinner,
    placeholder,
    onSearch = () => {},
    onReset = () => {},
  }: Props = $props();

  let inputRef = $state<HTMLElement>();

  const resetSearch = () => {
    name = '';
    onReset();
    inputRef?.focus();
  };

  const handleSearch = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      onSearch({ force: true });
    }
  };
</script>

<div
  class="lumen-search-input flex h-full items-center gap-2 px-2 py-1.5 text-sm {roundedBottom
    ? ''
    : 'lumen-search-input-open'}"
>
  <IconButton
    shape="round"
    color="secondary"
    variant="ghost"
    icon={mdiMagnify}
    aria-label={$t('search')}
    size="small"
    onclick={() => onSearch({ force: true })}
  />
  <input
    class="w-full bg-transparent text-immich-fg/75 outline-none placeholder:text-immich-fg/50 dark:text-immich-dark-fg dark:placeholder:text-immich-dark-fg/50"
    type="text"
    {placeholder}
    bind:value={name}
    bind:this={inputRef}
    onkeydown={handleSearch}
    oninput={() => onSearch({ force: false })}
  />
  {#if showLoadingSpinner}
    <div class="flex place-items-center">
      <LoadingSpinner />
    </div>
  {/if}
  {#if name}
    <IconButton
      shape="round"
      color="secondary"
      variant="ghost"
      icon={mdiClose}
      aria-label={$t('clear_value')}
      size="small"
      onclick={resetSearch}
    />
  {/if}
</div>
