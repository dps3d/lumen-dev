<script lang="ts">
  import Combobox, { asComboboxOptions, asSelectedOption } from '#lib/components/shared-components/Combobox.svelte';
  import { searchManager } from '#lib/managers/search-manager.svelte.ts';
  import { createQuery } from '#lib/queries/client.ts';
  import { getSearchSuggestionsQuery } from '#lib/queries/search.query.ts';
  import { SearchSuggestionType } from '@immich/sdk';
  import { Text } from '@immich/ui';
  import { mdiCellphoneLink } from '@mdi/js';
  import { t } from 'svelte-i18n';
  import SearchButton from './SearchButton.svelte';

  let filters = $derived(searchManager.filter.camera);

  const makeFilter = $derived(filters.make);
  const modelFilter = $derived(filters.model);

  const queries = {
    makes: createQuery(() => getSearchSuggestionsQuery({ $type: SearchSuggestionType.CameraMake, includeNull: true })),
    models: createQuery(() =>
      getSearchSuggestionsQuery({ $type: SearchSuggestionType.CameraModel, make: makeFilter, includeNull: true }),
    ),
  };

  const asValues = (results: Array<string | null> = []) => results.map((result) => result ?? '');

  const makes = $derived(asValues(queries.makes.data));
  const models = $derived(asValues(queries.models.data));
  const namedModels = $derived(models.filter((value) => value.length > 0));
  const hasUnnamedOption = $derived(models.includes(''));

  const findMatchingValue = (values: string[], target: string | undefined) => {
    if (target === undefined) {
      return undefined;
    }
    const normalized = target.trim().toLowerCase();
    return values.find((value) => value.trim().toLowerCase() === normalized);
  };

  $effect(() => {
    if (queries.makes.data && filters.make) {
      const matched = findMatchingValue(makes, filters.make);
      if (matched === undefined) {
        filters.make = undefined;
      } else if (matched !== filters.make) {
        filters.make = matched;
      }
    }
  });

  $effect(() => {
    if (queries.models.data && filters.model) {
      const matched = findMatchingValue(models, filters.model);
      if (matched === undefined) {
        filters.model = undefined;
      } else if (matched !== filters.model) {
        filters.model = matched;
      }
    }
  });

  const toggleModel = (value: string) => {
    filters.model = filters.model === value ? undefined : value;
  };
</script>

<div id="device-selection" class="space-y-4">
  {#if namedModels.length > 0 || hasUnnamedOption}
    <div class="flex flex-wrap gap-2">
      {#each namedModels.slice(0, 12) as model (model)}
        <SearchButton active={modelFilter === model} leadingIcon={mdiCellphoneLink} onclick={() => toggleModel(model)}>
          {model}
        </SearchButton>
      {/each}
      {#if hasUnnamedOption}
        <SearchButton active={modelFilter === ''} onclick={() => toggleModel('')}>
          {$t('lumen_without_device')}
        </SearchButton>
      {/if}
    </div>
  {:else if queries.models.isSuccess}
    <Text color="muted" size="small">{$t('lumen_no_devices_found')}</Text>
  {/if}

  <div class="grid grid-auto-fit-40 gap-2">
    <div class="w-full">
      <Combobox
        label={$t('make')}
        onSelect={(option) => (filters.make = option?.value)}
        options={asComboboxOptions(makes)}
        placeholder={$t('search_camera_make')}
        selectedOption={asSelectedOption(makeFilter)}
      />
    </div>

    <div class="w-full">
      <Combobox
        label={$t('model')}
        onSelect={(option) => (filters.model = option?.value)}
        options={asComboboxOptions(models)}
        placeholder={$t('search_camera_model')}
        selectedOption={asSelectedOption(modelFilter)}
      />
    </div>
  </div>
</div>
