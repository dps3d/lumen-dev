import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { uploadManager } from '#lib/managers/upload-manager.svelte.ts';
import { addAssetsToAlbumsMutation } from '#lib/queries/album.query.ts';
import { checkBulkUploadMutation } from '#lib/queries/asset.query.ts';
import { executeMutation } from '#lib/queries/client.ts';
import { uploadAssetsStore } from '#lib/stores/upload.ts';
import { UploadState } from '#lib/types.ts';
import { uploadRequest } from '#lib/utils.ts';
import { ExecutorQueue } from '#lib/utils/executor-queue.ts';
import { asQueryString } from '#lib/utils/shared-links.ts';
import {
  AssetMediaStatus,
  AssetUploadAction,
  AssetVisibility,
  getBaseUrl,
  updateAssetMetadata,
  updateBulkAssetMetadata,
  type AssetMediaResponseDto,
} from '@immich/sdk';
import { toastManager } from '@immich/ui';
import { tick } from 'svelte';
import { t } from 'svelte-i18n';
import { get } from 'svelte/store';
import { handleError } from './handle-error';

export const uploadExecutionQueue = new ExecutorQueue({ concurrency: 2 });

type FilePickerParam = { multiple?: boolean; extensions?: string[] };
type FileUploadParam = { multiple?: boolean; albumId?: string };

export type FileUploadOutcome = {
  file: File;
  status: 'uploaded' | 'duplicate' | 'error';
  assetId?: string;
};

export type FileUploadLiveState = {
  status: 'checking' | 'uploading' | 'uploaded' | 'duplicate' | 'error';
  progress?: number;
};

export type FileUploadStateCallback = (file: File, state: FileUploadLiveState) => void;

type DirectoryInputElement = HTMLInputElement & { webkitdirectory?: boolean };

const LUMEN_UPLOAD_CONTEXT_METADATA_KEY = 'lumen-upload-context';

export const extractTopLevelSubfolderName = (
  relativePath?: string | null,
  includesRootSegment = false,
): string | undefined => {
  if (!relativePath) {
    return undefined;
  }

  const segments = relativePath
    .split(/[/\\]+/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..');

  const requiredSegments = includesRootSegment ? 3 : 2;
  if (segments.length < requiredSegments) {
    return undefined;
  }

  const folderName = includesRootSegment ? segments[1] : segments[0];
  if (!folderName || folderName.length > 100) {
    return undefined;
  }

  return folderName;
};

export const isSupportedMediaFile = (file: File, extensions = uploadManager.getExtensions()): boolean => {
  const name = file.name.toLowerCase();
  return extensions.some((extension) => name.endsWith(extension));
};

export const openFolderPicker = async (): Promise<File[]> => {
  return new Promise<File[]>((resolve, reject) => {
    try {
      const folderSelector = document.createElement('input') as DirectoryInputElement;

      folderSelector.type = 'file';
      folderSelector.multiple = true;
      folderSelector.webkitdirectory = true;
      folderSelector.setAttribute('webkitdirectory', '');
      folderSelector.setAttribute('directory', '');

      folderSelector.addEventListener(
        'change',
        (e: Event) => {
          folderSelector.remove();

          const target = e.target as HTMLInputElement;
          resolve(target.files ? [...target.files] : []);
        },
        { passive: true },
      );

      folderSelector.addEventListener(
        'cancel',
        () => {
          folderSelector.remove();
          resolve([]);
        },
        { passive: true },
      );

      folderSelector.hidden = true;
      document.body.append(folderSelector);
      folderSelector.click();
    } catch (error) {
      reject(error);
    }
  });
};

export const openFilePicker = async (options: FilePickerParam = {}) => {
  const { multiple = true, extensions } = options;

  return new Promise<File[]>((resolve, reject) => {
    try {
      const fileSelector = document.createElement('input');

      fileSelector.type = 'file';
      fileSelector.multiple = multiple;

      if (extensions) {
        fileSelector.accept = extensions.join(',');
      }

      fileSelector.addEventListener(
        'change',
        (e: Event) => {
          fileSelector.remove();

          const target = e.target as HTMLInputElement;
          if (!target.files) {
            return;
          }

          const files = Array.from(target.files);
          resolve(files);
        },
        { passive: true },
      );

      fileSelector.addEventListener('cancel', () => fileSelector.remove(), { passive: true });

      // Safari requires the file selector to be mounted
      fileSelector.hidden = true;
      document.body.append(fileSelector);
      fileSelector.click();
    } catch (error) {
      console.log('Error selecting file', error);
      reject(error);
    }
  });
};

export const openFileUploadDialog = async (options: FileUploadParam = {}) => {
  const { albumId, multiple = true } = options;
  const extensions = uploadManager.getExtensions();
  const files = await openFilePicker({
    multiple,
    extensions,
  });

  return fileUploadHandler({ files, albumId });
};

export const pickFolderMediaFiles = async (): Promise<File[]> => {
  const files = await openFolderPicker();
  if (files.length === 0) {
    return [];
  }

  const extensions = uploadManager.getExtensions();
  const mediaFiles = files.filter((file) => isSupportedMediaFile(file, extensions));
  if (mediaFiles.length === 0) {
    toastManager.info(get(t)('folder_sync_no_media_found'));
    return [];
  }

  return mediaFiles;
};

export const openFolderUploadDialog = async (options: { albumId?: string } = {}): Promise<FileUploadOutcome[]> => {
  const mediaFiles = await pickFolderMediaFiles();
  if (mediaFiles.length === 0) {
    return [];
  }

  return checkAndUploadMediaBatch(mediaFiles, { albumId: options.albumId });
};

type FileUploadHandlerParams = Omit<
  FileUploaderParams,
  'deviceAssetId' | 'assetFile' | 'skipDuplicateCheck' | 'sourceFolderName' | 'onStateChange'
> & {
  files: File[];
  silentUnsupported?: boolean;
  precheckedFiles?: Set<File>;
  sourceFolderByFile?: WeakMap<File, string> | Map<File, string>;
  onFileStateChange?: FileUploadStateCallback;
};

export const fileUploadHandlerWithResults = async ({
  files,
  albumId,
  isLockedAssets = false,
  silentUnsupported = false,
  precheckedFiles,
  sourceFolderByFile,
  onFileStateChange,
}: FileUploadHandlerParams): Promise<FileUploadOutcome[]> => {
  const extensions = uploadManager.getExtensions();
  const promises: Array<Promise<FileUploadOutcome>> = [];
  for (const file of files) {
    if (isSupportedMediaFile(file, extensions)) {
      const deviceAssetId = getDeviceAssetId(file);
      const skipDuplicateCheck = precheckedFiles?.has(file) ?? false;
      const sourceFolderName =
        sourceFolderByFile?.get(file) ?? extractTopLevelSubfolderName(file.webkitRelativePath, true);
      uploadAssetsStore.addItem({ id: deviceAssetId, file, albumId });
      promises.push(
        uploadExecutionQueue.addTask(async () => {
          const result = await fileUploader({
            deviceAssetId,
            assetFile: file,
            albumId,
            isLockedAssets,
            skipDuplicateCheck,
            sourceFolderName,
            onStateChange: onFileStateChange ? (state) => onFileStateChange(file, state) : undefined,
          });
          return { file, ...result };
        }),
      );
    } else if (!silentUnsupported) {
      toastManager.warning(get(t)('unsupported_file_type', { values: { file: file.name, type: file.type } }), {
        timeout: 10_000,
      });
    }
  }

  return Promise.all(promises);
};

export const checkAndUploadMediaBatch = async (
  items: File[],
  options: {
    albumId?: string;
    isLockedAssets?: boolean;
    batchSize?: number;
    onProgress?: (checked: number, total: number) => void;
    onFileStateChange?: FileUploadStateCallback;
    onUploadPhaseStart?: (pendingCount: number) => void;
    sourceFolderByFile?: WeakMap<File, string> | Map<File, string>;
  } = {},
): Promise<FileUploadOutcome[]> => {
  if (items.length === 0) {
    return [];
  }

  if (authManager.isSharedLink) {
    options.onUploadPhaseStart?.(items.length);
    return fileUploadHandlerWithResults({
      files: items,
      albumId: options.albumId,
      isLockedAssets: options.isLockedAssets,
      silentUnsupported: true,
      sourceFolderByFile: options.sourceFolderByFile,
      onFileStateChange: options.onFileStateChange,
    });
  }

  const batchSize = options.batchSize ?? 50;
  const hashQueue = new ExecutorQueue({ concurrency: 4 });
  let checkedCount = 0;

  const checksums = await Promise.all(
    items.map((file) =>
      hashQueue.addTask(async () => {
        options.onFileStateChange?.(file, { status: 'checking', progress: 0 });
        try {
          return await hashFile(file);
        } catch (error) {
          console.error(`Error calculating sha1 file=${file.name})`, error);
          return undefined;
        } finally {
          checkedCount++;
          options.onProgress?.(checkedCount, items.length);
        }
      }),
    ),
  );

  const outcomes: Array<FileUploadOutcome | undefined> = Array.from({ length: items.length });
  const precheckedFiles = new Set<File>();
  const duplicateAssetIds: string[] = [];
  const duplicateFolderContext = new Map<string, string>();

  const hashableEntries = items
    .map((file, index) => ({ file, index, checksum: checksums[index] }))
    .filter((entry): entry is { file: File; index: number; checksum: string } => !!entry.checksum);

  for (let start = 0; start < hashableEntries.length; start += batchSize) {
    const chunk = hashableEntries.slice(start, start + batchSize);
    const response = await executeMutation(
      checkBulkUploadMutation,
      [
        {
          assetBulkUploadCheckDto: {
            assets: chunk.map((entry) => ({ id: String(entry.index), checksum: entry.checksum })),
          },
        },
      ],
      { onError: (error) => console.error('Error checking bulk upload batch', error) },
    );

    if (!response) {
      continue;
    }

    const resultById = new Map(response.results.map((result) => [result.id, result]));
    for (const entry of chunk) {
      const result = resultById.get(String(entry.index));
      if (!result) {
        continue;
      }

      if (result.action === AssetUploadAction.Reject && result.assetId) {
        outcomes[entry.index] = {
          file: entry.file,
          status: 'duplicate',
          assetId: result.assetId,
        };
        options.onFileStateChange?.(entry.file, { status: 'duplicate', progress: 100 });
        duplicateAssetIds.push(result.assetId);
        const folderName =
          options.sourceFolderByFile?.get(entry.file) ??
          extractTopLevelSubfolderName(entry.file.webkitRelativePath, true);
        if (folderName) {
          duplicateFolderContext.set(result.assetId, folderName);
        }
      } else {
        precheckedFiles.add(entry.file);
      }
    }
  }

  if (duplicateFolderContext.size > 0) {
    const metadataItems = [...duplicateFolderContext].map(([assetId, folderName]) => ({
      assetId,
      key: LUMEN_UPLOAD_CONTEXT_METADATA_KEY,
      value: { folderName },
    }));
    for (let start = 0; start < metadataItems.length; start += batchSize) {
      try {
        await updateBulkAssetMetadata({
          assetMetadataBulkUpsertDto: { items: metadataItems.slice(start, start + batchSize) },
        });
      } catch (error) {
        console.error('Error updating folder context for duplicate assets', error);
      }
    }
  }

  if (options.albumId && duplicateAssetIds.length > 0) {
    await executeMutation(() => addAssetsToAlbumsMutation({ notify: false }), {
      albumIds: [options.albumId],
      assetIds: duplicateAssetIds,
    });
  }

  const pendingEntries = items
    .map((file, index) => ({ file, index }))
    .filter((entry) => outcomes[entry.index] === undefined);

  if (pendingEntries.length > 0) {
    options.onUploadPhaseStart?.(pendingEntries.length);
    const uploadedOutcomes = await fileUploadHandlerWithResults({
      files: pendingEntries.map((entry) => entry.file),
      albumId: options.albumId,
      isLockedAssets: options.isLockedAssets,
      silentUnsupported: true,
      precheckedFiles,
      sourceFolderByFile: options.sourceFolderByFile,
      onFileStateChange: options.onFileStateChange,
    });

    for (const [offset, outcome] of uploadedOutcomes.entries()) {
      outcomes[pendingEntries[offset].index] = outcome;
    }
  }

  return outcomes.map((outcome, index) => outcome ?? { file: items[index], status: 'error' });
};

export const fileUploadHandler = async (params: FileUploadHandlerParams): Promise<string[]> => {
  const results = await fileUploadHandlerWithResults(params);
  return results.map((result) => result.assetId).filter((assetId): assetId is string => !!assetId);
};

function getDeviceAssetId(asset: File) {
  const relativeName = asset.webkitRelativePath || asset.name;
  return `web-${relativeName}-${asset.size}-${asset.lastModified}`;
}

const HASH_WORKER_POOL_SIZE = 4;
const HASH_WORKER_IDLE_TIMEOUT_MS = 15_000;

interface PooledHashWorker {
  worker: Worker;
  busy: boolean;
}

const hashWorkerPool: PooledHashWorker[] = [];
const hashTaskQueue: Array<{
  file: File;
  resolve: (checksum: string) => void;
  reject: (error: Error) => void;
}> = [];
let nextHashRequestId = 1;
let hashPoolIdleTimer: ReturnType<typeof setTimeout> | undefined;

const scheduleHashPoolCleanup = () => {
  if (hashPoolIdleTimer) {
    clearTimeout(hashPoolIdleTimer);
  }
  if (hashTaskQueue.length > 0 || hashWorkerPool.some((entry) => entry.busy)) {
    return;
  }
  hashPoolIdleTimer = setTimeout(() => {
    if (hashTaskQueue.length > 0 || hashWorkerPool.some((entry) => entry.busy)) {
      return;
    }
    for (const entry of hashWorkerPool) {
      entry.worker.terminate();
    }
    hashWorkerPool.length = 0;
  }, HASH_WORKER_IDLE_TIMEOUT_MS);
};

const pumpHashWorkerPool = () => {
  while (hashTaskQueue.length > 0) {
    let slot = hashWorkerPool.find((entry) => !entry.busy);
    if (!slot && hashWorkerPool.length < HASH_WORKER_POOL_SIZE) {
      slot = {
        worker: new Worker(new URL('../workers/hash-file.ts', import.meta.url), { type: 'module' }),
        busy: false,
      };
      hashWorkerPool.push(slot);
    }
    if (!slot) {
      return;
    }

    const task = hashTaskQueue.shift()!;
    const activeSlot = slot;
    const requestId = nextHashRequestId++;
    activeSlot.busy = true;

    if (hashPoolIdleTimer) {
      clearTimeout(hashPoolIdleTimer);
      hashPoolIdleTimer = undefined;
    }

    const cleanupListeners = () => {
      activeSlot.worker.removeEventListener('message', onMessage);
      activeSlot.worker.removeEventListener('error', onError);
    };

    const finishSlot = (healthy: boolean) => {
      cleanupListeners();
      if (healthy) {
        activeSlot.busy = false;
      } else {
        activeSlot.worker.terminate();
        const idx = hashWorkerPool.indexOf(activeSlot);
        if (idx !== -1) {
          hashWorkerPool.splice(idx, 1);
        }
      }
      pumpHashWorkerPool();
      scheduleHashPoolCleanup();
    };

    const onMessage = ({ data }: MessageEvent<{ id?: number; result?: string; error?: string }>) => {
      if (data.id !== undefined && data.id !== requestId) {
        return;
      }
      finishSlot(true);
      if (data.error) {
        task.reject(new Error(data.error));
      } else {
        task.resolve(data.result!);
      }
    };

    const onError = (event: ErrorEvent) => {
      finishSlot(false);
      task.reject(new Error(event.message));
    };

    activeSlot.worker.addEventListener('message', onMessage);
    activeSlot.worker.addEventListener('error', onError);
    activeSlot.worker.postMessage({ id: requestId, file: task.file });
  }
};

function hashFile(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    hashTaskQueue.push({ file, resolve, reject });
    pumpHashWorkerPool();
  });
}

type FileUploaderParams = {
  assetFile: File;
  albumId?: string;
  replaceAssetId?: string;
  isLockedAssets?: boolean;
  skipDuplicateCheck?: boolean;
  sourceFolderName?: string;
  onStateChange?: (state: FileUploadLiveState) => void;
  // TODO rework the asset uploader and remove this
  deviceAssetId: string;
};

// TODO: should probably use the @api SDK
async function fileUploader({
  assetFile,
  deviceAssetId,
  albumId,
  isLockedAssets = false,
  skipDuplicateCheck = false,
  sourceFolderName,
  onStateChange,
}: FileUploaderParams): Promise<{ assetId?: string; status: 'uploaded' | 'duplicate' | 'error' }> {
  const fileCreatedAt = new Date(assetFile.lastModified).toISOString();
  const $t = get(t);
  const wasInitiallyLoggedIn = !!authManager.authenticated;
  const resolvedFolderName = sourceFolderName ?? extractTopLevelSubfolderName(assetFile.webkitRelativePath, true);

  uploadAssetsStore.markStarted(deviceAssetId);

  try {
    const formData = new FormData();
    for (const [key, value] of Object.entries({
      fileCreatedAt,
      fileModifiedAt: new Date(assetFile.lastModified).toISOString(),
      isFavorite: 'false',
      assetData: new File([assetFile], assetFile.name),
    })) {
      formData.append(key, value);
    }

    if (resolvedFolderName) {
      formData.append(
        'metadata',
        JSON.stringify([{ key: LUMEN_UPLOAD_CONTEXT_METADATA_KEY, value: { folderName: resolvedFolderName } }]),
      );
    }

    if (isLockedAssets) {
      formData.append('visibility', AssetVisibility.Locked);
    }

    let responseData: { id: string; status: AssetMediaStatus; isTrashed?: boolean } | undefined;
    if (!authManager.isSharedLink && !skipDuplicateCheck) {
      uploadAssetsStore.updateItem(deviceAssetId, { message: $t('asset_hashing') });
      await tick();
      const onError = (error: unknown) => console.error(`Error calculating sha1 file=${assetFile.name})`, error);
      const checksum = await hashFile(assetFile).catch(onError);
      const response = checksum
        ? await executeMutation(
            checkBulkUploadMutation,
            [{ assetBulkUploadCheckDto: { assets: [{ id: assetFile.name, checksum }] } }],
            { onError },
          )
        : undefined;
      const checkUploadResult = response?.results[0];
      if (checkUploadResult?.action === AssetUploadAction.Reject && checkUploadResult.assetId) {
        responseData = {
          status: AssetMediaStatus.Duplicate,
          id: checkUploadResult.assetId,
          isTrashed: checkUploadResult.isTrashed,
        };
      }
    }

    if (!responseData) {
      const queryParams = asQueryString(authManager.params);

      uploadAssetsStore.updateItem(deviceAssetId, { message: $t('asset_uploading') });
      onStateChange?.({ status: 'uploading', progress: 0 });
      let lastReportedPercent = 0;
      let lastReportedAt = 0;
      const response = await uploadRequest<AssetMediaResponseDto>({
        url: getBaseUrl() + '/assets' + (queryParams ? `?${queryParams}` : ''),
        data: formData,
        onUploadProgress: (event) => {
          uploadAssetsStore.updateProgress(deviceAssetId, event.loaded, event.total);
          if (!onStateChange) {
            return;
          }
          const percent = event.total > 0 ? Math.min(100, Math.round((event.loaded / event.total) * 100)) : 0;
          const now = performance.now();
          if (percent !== lastReportedPercent && (percent === 100 || now - lastReportedAt >= 80)) {
            lastReportedPercent = percent;
            lastReportedAt = now;
            onStateChange({ status: 'uploading', progress: percent });
          }
        },
      });

      if (![200, 201].includes(response.status)) {
        throw new Error($t('errors.unable_to_upload_file'));
      }

      responseData = response.data;
    }

    if (responseData.status === AssetMediaStatus.Duplicate) {
      uploadAssetsStore.track('duplicate');
      onStateChange?.({ status: 'duplicate', progress: 100 });
      if (resolvedFolderName && !authManager.isSharedLink) {
        try {
          await updateAssetMetadata({
            id: responseData.id,
            assetMetadataUpsertDto: {
              items: [{ key: LUMEN_UPLOAD_CONTEXT_METADATA_KEY, value: { folderName: resolvedFolderName } }],
            },
          });
        } catch (error) {
          console.error('Error updating folder context for duplicate asset', error);
        }
      }
    } else {
      uploadAssetsStore.track('success');
      onStateChange?.({ status: 'uploaded', progress: 100 });
    }

    if (albumId && !authManager.isSharedLink) {
      uploadAssetsStore.updateItem(deviceAssetId, { message: $t('asset_adding_to_album') });
      await executeMutation(() => addAssetsToAlbumsMutation({ notify: false }), {
        albumIds: [albumId],
        assetIds: [responseData.id],
      });
      uploadAssetsStore.updateItem(deviceAssetId, { message: $t('asset_added_to_album') });
    }

    uploadAssetsStore.updateItem(deviceAssetId, {
      state: responseData.status === AssetMediaStatus.Duplicate ? UploadState.DUPLICATED : UploadState.DONE,
      assetId: responseData.id,
      isTrashed: responseData.isTrashed,
    });

    if (responseData.status !== AssetMediaStatus.Duplicate) {
      setTimeout(() => {
        uploadAssetsStore.removeItem(deviceAssetId);
      }, 1000);
    }

    return {
      assetId: responseData.id,
      status: responseData.status === AssetMediaStatus.Duplicate ? 'duplicate' : 'uploaded',
    };
  } catch (error) {
    if (wasInitiallyLoggedIn && !authManager.authenticated) {
      return { status: 'error' };
    }

    const errorMessage = handleError(error, $t('errors.unable_to_upload_file'));
    uploadAssetsStore.track('error');
    onStateChange?.({ status: 'error', progress: 0 });
    uploadAssetsStore.updateItem(deviceAssetId, { state: UploadState.ERROR, error: errorMessage });
    return { status: 'error' };
  }
}
