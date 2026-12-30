<script lang="ts">
  import { locale } from '#lib/stores/preferences.store.ts';
  import { getByteUnitString } from '#lib/utils/byte-units.ts';
  import type { FolderTreeNode, FolderUploadFileItem } from '#lib/utils/folder-upload-tree.ts';
  import { Icon } from '@immich/ui';
  import {
    mdiAlertCircleOutline,
    mdiCheck,
    mdiCheckCircleOutline,
    mdiChevronDown,
    mdiChevronRight,
    mdiFileImageOutline,
    mdiFileVideoOutline,
    mdiFolderOpenOutline,
    mdiFolderOutline,
    mdiLoading,
  } from '@mdi/js';
  import { untrack } from 'svelte';
  import Self from './FolderUploadTreeNode.svelte';

  interface Props {
    node: FolderTreeNode;
    depth?: number;
    defaultExpanded?: boolean;
  }

  let { node, depth = 0, defaultExpanded = false }: Props = $props();

  let expanded = $state(untrack(() => depth === 0 || defaultExpanded));

  const isVideoFile = (fileName: string): boolean =>
    /\.(?:mp4|mkv|webm|mov|avi|m4v|3gp|mts|m2ts|ts|wmv)$/i.test(fileName);

  const folderPercent = $derived.by(() => {
    if (node.totalBytes > 0) {
      return Math.min(100, Math.round((node.loadedBytes / node.totalBytes) * 100));
    }
    if (node.totalFiles > 0) {
      return Math.round((node.completedFiles / node.totalFiles) * 100);
    }
    return 0;
  });

  const isAllDone = $derived(node.totalFiles > 0 && node.completedFiles === node.totalFiles);

  const getFileIcon = (file: FolderUploadFileItem): string => {
    switch (file.status) {
      case 'uploading':
      case 'checking': {
        return mdiLoading;
      }
      case 'uploaded': {
        return mdiCheckCircleOutline;
      }
      case 'duplicate':
      case 'skipped': {
        return mdiCheck;
      }
      case 'error': {
        return mdiAlertCircleOutline;
      }
      default: {
        return isVideoFile(file.fileName) ? mdiFileVideoOutline : mdiFileImageOutline;
      }
    }
  };

  const getFileIconClass = (file: FolderUploadFileItem): string => {
    switch (file.status) {
      case 'uploading':
      case 'checking': {
        return 'text-immich-primary dark:text-immich-dark-primary';
      }
      case 'uploaded': {
        return 'text-emerald-600 dark:text-emerald-400';
      }
      case 'duplicate':
      case 'skipped': {
        return 'text-gray-400 dark:text-neutral-500';
      }
      case 'error': {
        return 'text-red-500';
      }
      default: {
        return 'text-gray-400 dark:text-neutral-400';
      }
    }
  };
</script>

<div class="select-none">
  <button
    type="button"
    class="flex w-full items-center gap-1.5 rounded-lg px-1.5 py-1 text-start text-xs transition-colors hover:bg-gray-100 dark:hover:bg-white/10"
    style:padding-inline-start={`${depth * 14 + 6}px`}
    aria-expanded={expanded}
    onclick={() => (expanded = !expanded)}
  >
    <Icon
      icon={expanded ? mdiChevronDown : mdiChevronRight}
      size="15"
      class="shrink-0 text-gray-400 dark:text-neutral-500"
    />
    <Icon
      icon={expanded ? mdiFolderOpenOutline : mdiFolderOutline}
      size="16"
      class="shrink-0 {node.activeFiles > 0
        ? 'text-immich-primary dark:text-immich-dark-primary'
        : isAllDone
          ? 'text-emerald-600 dark:text-emerald-400'
          : 'text-gray-500 dark:text-neutral-400'}"
    />
    <span class="min-w-0 flex-1 truncate {depth === 0 ? 'font-semibold' : 'font-medium'}">{node.name}</span>

    {#if node.activeFiles > 0}
      <div class="hidden h-1.5 w-14 overflow-hidden rounded-full bg-gray-200 sm:block dark:bg-white/10">
        <div
          class="h-full rounded-full bg-immich-primary transition-all dark:bg-immich-dark-primary"
          style:width={`${folderPercent}%`}
        ></div>
      </div>
    {/if}

    <span class="shrink-0 text-[11px] text-gray-500 tabular-nums dark:text-neutral-400">
      {node.completedFiles}/{node.totalFiles} · {getByteUnitString(node.totalBytes, $locale)}
    </span>
  </button>

  {#if expanded}
    <div class="flex flex-col">
      {#each node.folders as childFolder (childFolder.path)}
        <Self node={childFolder} depth={depth + 1} defaultExpanded={depth === 0 && node.folders.length <= 4} />
      {/each}

      {#each node.files as file (file.id)}
        <div
          class="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs text-gray-700 dark:text-neutral-300"
          style:padding-inline-start={`${(depth + 1) * 14 + 20}px`}
          title={file.relativePath}
        >
          <Icon
            icon={getFileIcon(file)}
            size="14"
            spin={file.status === 'uploading' || file.status === 'checking'}
            class="shrink-0 {getFileIconClass(file)}"
          />
          <span
            class="min-w-0 flex-1 truncate {file.status === 'duplicate' || file.status === 'skipped'
              ? 'text-gray-400 dark:text-neutral-500'
              : ''}"
          >
            {file.fileName}
          </span>
          {#if file.status === 'uploading'}
            <span
              class="shrink-0 text-[11px] font-medium text-immich-primary tabular-nums dark:text-immich-dark-primary"
            >
              {file.progress}%
            </span>
          {/if}
          <span class="shrink-0 text-[11px] text-gray-400 tabular-nums dark:text-neutral-500">
            {getByteUnitString(file.size, $locale)}
          </span>
        </div>
      {/each}
    </div>
  {/if}
</div>
