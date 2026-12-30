<script lang="ts">
  import { folderSyncManager } from '#lib/managers/folder-sync-manager.svelte.ts';
  import { locale } from '#lib/stores/preferences.store.ts';
  import { getByteUnitString } from '#lib/utils/byte-units.ts';
  import { buildFolderUploadScaffold, computeFolderTreeFromScaffold } from '#lib/utils/folder-upload-tree.ts';
  import { Icon, IconButton, LoadingSpinner } from '@immich/ui';
  import { mdiCheckCircleOutline, mdiChevronDown, mdiChevronRight, mdiClose, mdiFileTreeOutline } from '@mdi/js';
  import { untrack } from 'svelte';
  import { t } from 'svelte-i18n';
  import FolderUploadTreeNode from './FolderUploadTreeNode.svelte';

  let showTree = $state(true);

  const session = $derived(folderSyncManager.uploadSession);
  const scaffold = $derived.by(() => {
    if (!session) {
      return null;
    }
    void session.structureVersion;
    const rootName = session.rootName;
    return untrack(() => buildFolderUploadScaffold(rootName, session.files));
  });
  const tree = $derived(session && scaffold ? computeFolderTreeFromScaffold(scaffold, session.files) : null);
  const percent = $derived.by(() => {
    if (!session || !tree || tree.totalFiles === 0) {
      return 0;
    }
    if (session.phase === 'done') {
      return 100;
    }
    if (session.phase === 'scanning') {
      return 0;
    }
    if (session.phase === 'hashing') {
      return session.totalToCheck > 0
        ? Math.min(99, Math.round((session.checkedFiles / session.totalToCheck) * 100))
        : 0;
    }
    return tree.totalBytes > 0
      ? Math.min(100, Math.round((tree.loadedBytes / tree.totalBytes) * 100))
      : Math.round((tree.completedFiles / tree.totalFiles) * 100);
  });

  const phaseTitle = $derived.by(() => {
    if (!session) {
      return '';
    }
    switch (session.phase) {
      case 'scanning': {
        return $t('folder_sync_scanning', { values: { name: session.rootName } });
      }
      case 'hashing': {
        return $t('folder_sync_checking_duplicates', {
          values: { checked: session.checkedFiles, total: session.totalToCheck },
        });
      }
      case 'uploading': {
        return $t('folder_sync_uploading_folder', { values: { name: session.rootName } });
      }
      case 'done': {
        return $t('folder_sync_upload_complete', { values: { name: session.rootName } });
      }
    }
  });
</script>

{#if session && tree}
  <div class="flex flex-col gap-2.5 rounded-xl border border-gray-200 bg-subtle p-3 text-xs dark:border-white/10">
    <div class="flex items-center justify-between gap-2">
      <div class="flex min-w-0 items-center gap-2">
        {#if session.phase === 'done'}
          <Icon icon={mdiCheckCircleOutline} size="18" class="shrink-0 text-emerald-600 dark:text-emerald-400" />
        {:else}
          <LoadingSpinner size="small" />
        {/if}
        <span class="truncate text-sm font-medium">{phaseTitle}</span>
      </div>

      <div class="flex shrink-0 items-center gap-1.5">
        <span class="text-xs font-semibold tabular-nums">{percent}%</span>
        {#if session.phase === 'done'}
          <IconButton
            shape="round"
            color="secondary"
            variant="ghost"
            size="small"
            icon={mdiClose}
            aria-label={$t('close')}
            onclick={() => folderSyncManager.clearUploadSession()}
          />
        {/if}
      </div>
    </div>

    <div class="h-2 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-white/10">
      {#if session.phase === 'scanning'}
        <div class="h-full w-1/3 animate-pulse rounded-full bg-immich-primary dark:bg-immich-dark-primary"></div>
      {:else}
        <div
          class="h-full rounded-full transition-all duration-200 {session.phase === 'done'
            ? 'bg-emerald-500'
            : 'bg-immich-primary dark:bg-immich-dark-primary'}"
          style:width={`${percent}%`}
        ></div>
      {/if}
    </div>

    <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500 dark:text-neutral-400">
      <span class="tabular-nums">
        {tree.completedFiles}/{tree.totalFiles} · {getByteUnitString(tree.loadedBytes, $locale)} / {getByteUnitString(
          tree.totalBytes,
          $locale,
        )}
      </span>

      <span class="tabular-nums">
        {$t('folder_sync_stats', {
          values: {
            uploaded: tree.uploadedFiles,
            existing: tree.duplicateFiles + tree.skippedFiles,
            total: tree.totalFiles,
          },
        })}
        {#if tree.errorFiles > 0}
          · <span class="text-red-500">{$t('errors')}: {tree.errorFiles}</span>
        {/if}
      </span>
    </div>

    {#if session.files.length > 0}
      <div class="border-t border-gray-200/80 pt-2 dark:border-white/10">
        <button
          type="button"
          class="flex w-full items-center justify-between gap-2 rounded-lg p-1 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-100 dark:text-neutral-200 dark:hover:bg-white/10"
          aria-expanded={showTree}
          onclick={() => (showTree = !showTree)}
        >
          <span class="flex items-center gap-1.5">
            <Icon icon={mdiFileTreeOutline} size="15" />
            <span>{$t('folder_sync_file_structure')}</span>
          </span>
          <Icon icon={showTree ? mdiChevronDown : mdiChevronRight} size="16" />
        </button>

        {#if showTree}
          <div
            class="mt-1.5 max-h-60 immich-scrollbar overflow-y-auto rounded-lg border border-gray-200/80 bg-white/70 p-1.5 dark:border-white/10 dark:bg-black/25"
          >
            <FolderUploadTreeNode node={tree} depth={0} defaultExpanded={true} />
          </div>
        {/if}
      </div>
    {/if}
  </div>
{/if}
