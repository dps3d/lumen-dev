<script lang="ts">
  interface Props {
    filters: string[];
    labels?: string[];
    selected: string;
    label: string;
    onSelect: (selected: string) => void;
  }

  const { filters, selected, label, labels, onSelect }: Props = $props();

  const id = $props.id();
</script>

<fieldset class="lumen-group-tab flex h-full p-0.5 ring-primary/40 has-focus-visible:ring">
  <legend class="sr-only">{label}</legend>
  {#each filters as filter, index (`${id}-${index}`)}
    <div class="group">
      <input
        type="radio"
        name={id}
        id="{id}-{index}"
        class="peer sr-only"
        value={filter}
        checked={filter === selected}
        onchange={() => onSelect(filter)}
      />
      <label
        for="{id}-{index}"
        class="lumen-group-tab-item flex h-full cursor-pointer items-center rounded-[0.35rem] px-3.5 text-sm text-immich-fg/75 transition-colors dark:text-immich-dark-fg/80"
      >
        {labels?.[index] ?? filter}
      </label>
    </div>
  {/each}
</fieldset>
