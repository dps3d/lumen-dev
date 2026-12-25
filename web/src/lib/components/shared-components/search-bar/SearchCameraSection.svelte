<script lang="ts">
  import Combobox, { asComboboxOptions, asSelectedOption } from '#lib/components/shared-components/Combobox.svelte';
  import { searchManager } from '#lib/managers/search-manager.svelte.ts';
  import { createQuery } from '#lib/queries/client.ts';
  import { getSearchSuggestionsQuery } from '#lib/queries/search.query.ts';
  import { SearchSuggestionType } from '@immich/sdk';
  import { Text } from '@immich/ui';
  import { t } from 'svelte-i18n';

  let filters = $derived(searchManager.filter.camera);

  const makeFilter = $derived(filters.make);
  const modelFilter = $derived(filters.model);
  const lensModelFilter = $derived(filters.lensModel);

  const queries = {
    makes: createQuery(() => getSearchSuggestionsQuery({ $type: SearchSuggestionType.CameraMake, includeNull: true })),
    models: createQuery(() =>
      getSearchSuggestionsQuery({ $type: SearchSuggestionType.CameraModel, make: makeFilter, includeNull: true }),
    ),
    lensModels: createQuery(() =>
      getSearchSuggestionsQuery({
        $type: SearchSuggestionType.CameraLensModel,
        make: makeFilter,
        model: modelFilter,
        includeNull: true,
      }),
    ),
  };

  const asValues = (results: Array<string | null> = []) => results.map((result) => result ?? '');

  const makes = $derived(asValues(queries.makes.data));
  const models = $derived(asValues(queries.models.data));
  const lensModels = $derived(asValues(queries.lensModels.data));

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

  $effect(() => {
    if (queries.lensModels.data && filters.lensModel) {
      const matched = findMatchingValue(lensModels, filters.lensModel);
      if (matched === undefined) {
        filters.lensModel = undefined;
      } else if (matched !== filters.lensModel) {
        filters.lensModel = matched;
      }
    }
  });
</script>

<div id="camera-selection">
  <Text fontWeight="medium" class="pb-5">{$t('camera')}</Text>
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

    <div class="w-full">
      <Combobox
        label={$t('lens_model')}
        onSelect={(option) => (filters.lensModel = option?.value)}
        options={asComboboxOptions(lensModels)}
        placeholder={$t('search_camera_lens_model')}
        selectedOption={asSelectedOption(lensModelFilter)}
      />
    </div>
  </div>
</div>
