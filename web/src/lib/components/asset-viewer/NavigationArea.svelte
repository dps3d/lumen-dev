<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    onClick: (e: MouseEvent) => void;
    label: string;
    outer?: boolean;
    children?: Snippet;
  }

  let { onClick, label, outer = false, children }: Props = $props();
</script>

<button
  type="button"
  class={outer
    ? 'mx-1 my-auto rounded-full bg-black/40 p-2.5 text-white/85 shadow-lg backdrop-blur-sm transition hover:bg-black/70 hover:text-white'
    : 'mx-4 my-auto rounded-full p-3 text-gray-500 transition hover:bg-gray-500 hover:text-white'}
  aria-label={label}
  onclick={onClick}
>
  {@render children?.()}
</button>
