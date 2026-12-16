<script lang="ts">
  interface Props {
    variant?: 'icon' | 'inline';
    size?: 'tiny' | 'small' | 'medium' | 'large' | 'giant';
    class?: string;
  }

  let { variant = 'inline', size = 'medium', class: className = '' }: Props = $props();

  const uid = $props.id();

  const iconSizeMap: Record<NonNullable<Props['size']>, string> = {
    tiny: 'size-5',
    small: 'size-7',
    medium: 'size-9',
    large: 'size-12',
    giant: 'size-24',
  };

  const textSizeMap: Record<NonNullable<Props['size']>, string> = {
    tiny: 'text-sm',
    small: 'text-lg',
    medium: 'text-2xl',
    large: 'text-3xl',
    giant: 'text-5xl',
  };
</script>

<span
  class="inline-flex shrink-0 items-center gap-2 select-none sm:gap-3.5 {className}"
  aria-label="Lumen"
>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 64 64"
    fill="none"
    class="shrink-0 {iconSizeMap[size]}"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="lumen-ring-{uid}" x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#FBBF24" />
        <stop offset="50%" stop-color="#F43F5E" />
        <stop offset="100%" stop-color="#6366F1" />
      </linearGradient>
      <linearGradient id="lumen-star-{uid}" x1="16" y1="14" x2="48" y2="50" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#FDE68A" />
        <stop offset="45%" stop-color="#FB923C" />
        <stop offset="100%" stop-color="#818CF8" />
      </linearGradient>
    </defs>

    <!-- Outer luminous aperture ring -->
    <circle
      cx="32"
      cy="32"
      r="26"
      stroke="url(#lumen-ring-{uid})"
      stroke-width="4.5"
    />

    <!-- Radiant 4-point lumen star -->
    <path
      d="M32 12C33.6 24.4 39.6 30.4 52 32C39.6 33.6 33.6 39.6 32 52C30.4 39.6 24.4 33.6 12 32C24.4 30.4 30.4 24.4 32 12Z"
      fill="url(#lumen-star-{uid})"
    />

    <!-- Subtle diagonal aperture rays -->
    <circle cx="21" cy="21" r="2.2" fill="#FBBF24" opacity="0.85" />
    <circle cx="43" cy="21" r="2.2" fill="#F43F5E" opacity="0.85" />
    <circle cx="43" cy="43" r="2.2" fill="#6366F1" opacity="0.85" />
    <circle cx="21" cy="43" r="2.2" fill="#FB923C" opacity="0.85" />
  </svg>

  {#if variant === 'inline'}
    <span
      class="inline-block origin-left font-semibold tracking-[0.08em] text-neutral-900 sm:scale-x-110 sm:tracking-[0.14em] dark:text-neutral-50 max-sm:text-base {textSizeMap[size]}"
    >
      Lumen
    </span>
  {/if}
</span>
