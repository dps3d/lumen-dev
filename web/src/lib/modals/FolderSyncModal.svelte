<script lang="ts">
  import FolderUploadProgressCard from '#lib/components/folder-sync/FolderUploadProgressCard.svelte';
  import { folderSyncManager, type SyncedFolderSummary } from '#lib/managers/folder-sync-manager.svelte.ts';
  import { handlePromiseError } from '#lib/utils.ts';
  import { BasicModal, Button, Icon, IconButton, LoadingSpinner, Text } from '@immich/ui';
  import {
    mdiFolderOutline,
    mdiFolderPlusOutline,
    mdiFolderSyncOutline,
    mdiFolderUploadOutline,
    mdiRefresh,
    mdiSync,
    mdiTrashCanOutline,
  } from '@mdi/js';
  import { DateTime } from 'luxon';
  import { onMount } from 'svelte';
  import { locale, t } from 'svelte-i18n';

  type Props = {
    onClose: () => void;
  };

  let { onClose }: Props = $props();

  onMount(() => {
    handlePromiseError(folderSyncManager.load());
  });

  const formatLastSynced = (timestamp: number | null): string => {
    if (!timestamp) {
      return $t('folder_sync_never_synced');
    }

    return $t('folder_sync_last_synced', {
      values: {
        date: DateTime.fromMillis(timestamp).toLocaleString(DateTime.DATETIME_SHORT, {
          locale: $locale ?? undefined,
        }),
      },
    });
  };

  const formatFolderStats = (folder: SyncedFolderSummary): string | null => {
    if (!folder.lastStats) {
      return null;
    }

    return $t('folder_sync_stats', {
      values: {
        uploaded: folder.lastStats.uploaded,
        existing: folder.lastStats.duplicates + folder.lastStats.skippedCached,
        total: folder.lastStats.totalFound,
      },
    });
  };
</script>

<BasicModal
  title={$t('folder_sync_title')}
  icon={mdiFolderSyncOutline}
  size={folderSyncManager.uploadSession ? 'large' : 'medium'}
  {onClose}
>
  <div class="flex flex-col gap-4">
    <Text size="small" color="muted">{$t('folder_sync_description')}</Text>

    {#if folderSyncManager.isDirectoryPickerSupported}
      <div class="flex flex-wrap items-center gap-2">
        <Button
          leadingIcon={mdiFolderPlusOutline}
          color="secondary"
          variant="outline"
          size="small"
          disabled={folderSyncManager.isSyncing}
          onclick={() => handlePromiseError(folderSyncManager.addFolder())}
        >
          {$t('folder_sync_add_folder')}
        </Button>

        <Button
          leadingIcon={mdiSync}
          color="primary"
          size="small"
          disabled={folderSyncManager.isSyncing || folderSyncManager.folders.length === 0}
          onclick={() => handlePromiseError(folderSyncManager.syncAllFolders())}
        >
          {$t('folder_sync_sync_all')}
        </Button>

        <Button
          leadingIcon={mdiFolderUploadOutline}
          color="secondary"
          variant="ghost"
          size="small"
          disabled={folderSyncManager.isSyncing}
          onclick={() => handlePromiseError(folderSyncManager.syncOneTimeFolder())}
        >
          {$t('folder_sync_select_folder_once')}
        </Button>
      </div>

      {#if folderSyncManager.uploadSession}
        <FolderUploadProgressCard />
      {:else if folderSyncManager.isSyncing && folderSyncManager.progressMessage}
        <div class="flex items-center gap-2 rounded-lg border bg-subtle px-3 py-2 text-xs">
          <LoadingSpinner size="small" />
          <span class="truncate">{folderSyncManager.progressMessage}</span>
        </div>
      {/if}

      {#if folderSyncManager.isLoading}
        <div class="flex justify-center py-6">
          <LoadingSpinner />
        </div>
      {:else if folderSyncManager.folders.length === 0}
        <div class="rounded-xl border border-dashed px-4 py-8 text-center">
          <Text size="small" color="muted">{$t('folder_sync_empty')}</Text>
        </div>
      {:else}
        <div class="flex max-h-80 flex-col gap-2 overflow-y-auto">
          {#each folderSyncManager.folders as folder (folder.id)}
            <div class="flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5">
              <div class="flex min-w-0 items-start gap-2.5">
                <Icon icon={mdiFolderOutline} size="20" class="mt-0.5 shrink-0 text-primary" />
                <div class="min-w-0">
                  <div class="truncate text-sm font-medium">{folder.name}</div>
                  <div class="text-xs text-muted">{formatLastSynced(folder.lastSyncedAt)}</div>
                  {#if formatFolderStats(folder)}
                    <div class="text-xs text-muted">{formatFolderStats(folder)}</div>
                  {/if}
                </div>
              </div>

              <div class="flex shrink-0 items-center gap-1">
                {#if folderSyncManager.isSyncing && folderSyncManager.activeFolderId === folder.id}
                  <LoadingSpinner size="small" />
                {:else}
                  <IconButton
                    shape="round"
                    color="primary"
                    variant="ghost"
                    size="small"
                    icon={mdiSync}
                    title={$t('folder_sync_sync_folder')}
                    aria-label={$t('folder_sync_sync_folder')}
                    disabled={folderSyncManager.isSyncing}
                    onclick={() => handlePromiseError(folderSyncManager.syncFolder(folder.id))}
                  />
                  <IconButton
                    shape="round"
                    color="secondary"
                    variant="ghost"
                    size="small"
                    icon={mdiRefresh}
                    title={$t('folder_sync_clear_cache')}
                    aria-label={$t('folder_sync_clear_cache')}
                    disabled={folderSyncManager.isSyncing}
                    onclick={() => handlePromiseError(folderSyncManager.clearFolderCache(folder.id))}
                  />
                  <IconButton
                    shape="round"
                    color="danger"
                    variant="ghost"
                    size="small"
                    icon={mdiTrashCanOutline}
                    title={$t('folder_sync_remove_folder')}
                    aria-label={$t('folder_sync_remove_folder')}
                    disabled={folderSyncManager.isSyncing}
                    onclick={() => handlePromiseError(folderSyncManager.removeFolder(folder.id))}
                  />
                {/if}
              </div>
            </div>
          {/each}
        </div>
      {/if}
    {:else}
      <div class="flex flex-col gap-3 rounded-xl border p-4">
        <Text size="small" color="muted">{$t('folder_sync_browser_fallback_note')}</Text>
        <div>
          <Button
            leadingIcon={mdiFolderUploadOutline}
            color="primary"
            size="small"
            disabled={folderSyncManager.isSyncing}
            onclick={() => handlePromiseError(folderSyncManager.syncOneTimeFolder())}
          >
            {$t('folder_sync_select_folder_once')}
          </Button>
        </div>
        {#if folderSyncManager.uploadSession}
          <FolderUploadProgressCard />
        {/if}
      </div>
    {/if}
  </div>
</BasicModal>
