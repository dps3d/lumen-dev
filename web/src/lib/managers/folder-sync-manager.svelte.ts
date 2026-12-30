import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { uploadManager } from '#lib/managers/upload-manager.svelte.ts';
import {
  checkAndUploadMediaBatch,
  extractTopLevelSubfolderName,
  isSupportedMediaFile,
  pickFolderMediaFiles,
  type FileUploadLiveState,
  type FileUploadOutcome,
} from '#lib/utils/file-uploader.ts';
import {
  computeFileLoadedBytes,
  type FolderUploadFileItem,
  type FolderUploadFileStatus,
} from '#lib/utils/folder-upload-tree.ts';
import { toastManager } from '@immich/ui';
import { t } from 'svelte-i18n';
import { SvelteMap } from 'svelte/reactivity';
import { get } from 'svelte/store';

type PermissionStateValue = 'granted' | 'denied' | 'prompt';

interface DirectoryPermissionDescriptor {
  mode?: 'read' | 'readwrite';
}

interface PickerEntryHandle {
  readonly kind: 'file' | 'directory';
  readonly name: string;
  isSameEntry(other: PickerEntryHandle): Promise<boolean>;
}

interface FilePickerHandle extends PickerEntryHandle {
  readonly kind: 'file';
  getFile(): Promise<File>;
}

interface DirectoryPickerHandle extends PickerEntryHandle {
  readonly kind: 'directory';
  values(): AsyncIterableIterator<FilePickerHandle | DirectoryPickerHandle>;
  queryPermission(descriptor?: DirectoryPermissionDescriptor): Promise<PermissionStateValue>;
  requestPermission(descriptor?: DirectoryPermissionDescriptor): Promise<PermissionStateValue>;
}

declare const showDirectoryPicker:
  ((options?: DirectoryPermissionDescriptor) => Promise<DirectoryPickerHandle>) | undefined;

export interface FolderSyncStats {
  totalFound: number;
  uploaded: number;
  duplicates: number;
  skippedCached: number;
  errors: number;
}

export type FolderUploadPhase = 'scanning' | 'hashing' | 'uploading' | 'done';

export interface FolderUploadSession {
  rootName: string;
  phase: FolderUploadPhase;
  structureVersion: number;
  checkedFiles: number;
  totalToCheck: number;
  files: FolderUploadFileItem[];
}

export interface SyncedFolderSummary {
  id: string;
  name: string;
  addedAt: number;
  lastSyncedAt: number | null;
  lastStats: FolderSyncStats | null;
}

interface StoredFolderRecord extends SyncedFolderSummary {
  userId: string;
  handle: DirectoryPickerHandle;
}

interface StoredSyncedFileRecord {
  key: string;
  folderId: string;
  relativePath: string;
  size: number;
  lastModified: number;
  assetId: string;
  syncedAt: number;
}

const DB_NAME = 'lumen-folder-sync';
const DB_VERSION = 1;
const FOLDERS_STORE = 'folders';
const SYNCED_FILES_STORE = 'syncedFiles';
const SYNCED_FILES_FOLDER_INDEX = 'byFolder';

const IGNORED_DIRECTORY_NAMES = new Set([
  '.git',
  '.trash',
  '.trashes',
  '@eadir',
  '$recycle.bin',
  'system volume information',
  'node_modules',
]);

const openDatabase = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.addEventListener('upgradeneeded', () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(FOLDERS_STORE)) {
        db.createObjectStore(FOLDERS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SYNCED_FILES_STORE)) {
        const store = db.createObjectStore(SYNCED_FILES_STORE, { keyPath: 'key' });
        store.createIndex(SYNCED_FILES_FOLDER_INDEX, 'folderId', { unique: false });
      }
    });

    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () => reject(request.error ?? new Error('Failed to open folder sync database')));
  });

const requestToPromise = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () => reject(request.error ?? new Error('IndexedDB request failed')));
  });

const waitForTransaction = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.addEventListener('complete', () => resolve());
    transaction.addEventListener('error', () => reject(transaction.error ?? new Error('IndexedDB transaction failed')));
    transaction.addEventListener('abort', () =>
      reject(transaction.error ?? new Error('IndexedDB transaction aborted')),
    );
  });

const getCurrentUserId = (): string | null => (authManager.authenticated ? authManager.user.id : null);

const getAllFolderRecords = async (userId: string): Promise<StoredFolderRecord[]> => {
  const db = await openDatabase();
  try {
    const tx = db.transaction(FOLDERS_STORE, 'readonly');
    const records = await requestToPromise(tx.objectStore(FOLDERS_STORE).getAll() as IDBRequest<StoredFolderRecord[]>);
    return records.filter((record) => record.userId === userId).sort((a, b) => a.addedAt - b.addedAt);
  } finally {
    db.close();
  }
};

const putFolderRecord = async (record: StoredFolderRecord): Promise<void> => {
  const db = await openDatabase();
  try {
    const tx = db.transaction(FOLDERS_STORE, 'readwrite');
    tx.objectStore(FOLDERS_STORE).put(record);
    await waitForTransaction(tx);
  } finally {
    db.close();
  }
};

const deleteSyncedFilesForFolder = async (db: IDBDatabase, folderId: string): Promise<void> => {
  const tx = db.transaction(SYNCED_FILES_STORE, 'readwrite');
  const index = tx.objectStore(SYNCED_FILES_STORE).index(SYNCED_FILES_FOLDER_INDEX);
  const keys = await requestToPromise(index.getAllKeys(folderId));
  const store = tx.objectStore(SYNCED_FILES_STORE);
  for (const key of keys) {
    store.delete(key);
  }
  await waitForTransaction(tx);
};

const deleteFolderAndCache = async (folderId: string): Promise<void> => {
  const db = await openDatabase();
  try {
    await deleteSyncedFilesForFolder(db, folderId);
    const tx = db.transaction(FOLDERS_STORE, 'readwrite');
    tx.objectStore(FOLDERS_STORE).delete(folderId);
    await waitForTransaction(tx);
  } finally {
    db.close();
  }
};

const clearSyncedFilesCache = async (folderId: string): Promise<void> => {
  const db = await openDatabase();
  try {
    await deleteSyncedFilesForFolder(db, folderId);
  } finally {
    db.close();
  }
};

const getSyncedFilesByFolder = async (folderId: string): Promise<Record<string, StoredSyncedFileRecord>> => {
  const db = await openDatabase();
  try {
    const tx = db.transaction(SYNCED_FILES_STORE, 'readonly');
    const index = tx.objectStore(SYNCED_FILES_STORE).index(SYNCED_FILES_FOLDER_INDEX);
    const records = await requestToPromise(index.getAll(folderId) as IDBRequest<StoredSyncedFileRecord[]>);
    const map: Record<string, StoredSyncedFileRecord> = {};
    for (const record of records) {
      map[record.relativePath] = record;
    }
    return map;
  } finally {
    db.close();
  }
};

const putSyncedFileRecords = async (records: StoredSyncedFileRecord[]): Promise<void> => {
  if (records.length === 0) {
    return;
  }
  const db = await openDatabase();
  try {
    const tx = db.transaction(SYNCED_FILES_STORE, 'readwrite');
    const store = tx.objectStore(SYNCED_FILES_STORE);
    for (const record of records) {
      store.put(record);
    }
    await waitForTransaction(tx);
  } finally {
    db.close();
  }
};

const toSummary = ({ id, name, addedAt, lastSyncedAt, lastStats }: StoredFolderRecord): SyncedFolderSummary => ({
  id,
  name,
  addedAt,
  lastSyncedAt,
  lastStats,
});

const ensureReadPermission = async (handle: DirectoryPickerHandle): Promise<boolean> => {
  const current = await handle.queryPermission({ mode: 'read' });
  if (current === 'granted') {
    return true;
  }
  const requested = await handle.requestPermission({ mode: 'read' });
  return requested === 'granted';
};

const collectMediaFiles = async (
  directoryHandle: DirectoryPickerHandle,
  extensions: string[],
  prefix = '',
  onFileFound?: (item: { file: File; relativePath: string }) => void,
): Promise<Array<{ file: File; relativePath: string }>> => {
  const results: Array<{ file: File; relativePath: string }> = [];

  for await (const entry of directoryHandle.values()) {
    const entryPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === 'directory') {
      if (IGNORED_DIRECTORY_NAMES.has(entry.name.toLowerCase())) {
        continue;
      }
      const nested = await collectMediaFiles(entry, extensions, entryPath, onFileFound);
      results.push(...nested);
    } else if (entry.kind === 'file') {
      const lowerName = entry.name.toLowerCase();
      if (extensions.every((extension) => !lowerName.endsWith(extension))) {
        continue;
      }
      const file = await entry.getFile();
      if (isSupportedMediaFile(file, extensions)) {
        const discoveredItem = { file, relativePath: entryPath };
        results.push(discoveredItem);
        onFileFound?.(discoveredItem);
      }
    }
  }

  return results;
};

const summarizeOutcomes = (
  outcomes: FileUploadOutcome[],
  totalFound: number,
  skippedCached: number,
): FolderSyncStats => {
  let uploaded = 0;
  let duplicates = 0;
  let errors = 0;

  for (const outcome of outcomes) {
    if (outcome.status === 'uploaded') {
      uploaded++;
    } else if (outcome.status === 'duplicate') {
      duplicates++;
    } else {
      errors++;
    }
  }

  return { totalFound, uploaded, duplicates, skippedCached, errors };
};

class FolderSyncManager {
  folders = $state<SyncedFolderSummary[]>([]);
  isLoading = $state(false);
  isSyncing = $state(false);
  activeFolderId = $state<string | null>(null);
  progressMessage = $state('');
  uploadSession = $state<FolderUploadSession | null>(null);

  #loadedUserId: string | null = null;
  #recordsById = new Map<string, StoredFolderRecord>();

  get uploadPercent(): number {
    const session = this.uploadSession;
    if (!session || session.files.length === 0) {
      return 0;
    }

    if (session.phase === 'done') {
      return 100;
    }

    if (session.phase === 'scanning') {
      return 0;
    }

    if (session.phase === 'hashing') {
      if (session.totalToCheck <= 0) {
        return 0;
      }
      return Math.min(99, Math.round((session.checkedFiles / session.totalToCheck) * 100));
    }

    let totalBytes = 0;
    let loadedBytes = 0;
    for (const file of session.files) {
      totalBytes += file.size;
      loadedBytes += computeFileLoadedBytes(file);
    }

    if (totalBytes <= 0) {
      const completed = session.files.filter(
        (file) =>
          file.status === 'uploaded' ||
          file.status === 'duplicate' ||
          file.status === 'skipped' ||
          file.status === 'error',
      ).length;
      return Math.round((completed / session.files.length) * 100);
    }

    return Math.min(100, Math.round((loadedBytes / totalBytes) * 100));
  }

  clearUploadSession() {
    if (this.isSyncing) {
      return;
    }
    this.uploadSession = null;
  }

  #updateSessionFile(index: number, status: FolderUploadFileStatus, progress?: number) {
    if (!this.uploadSession) {
      return;
    }
    const item = this.uploadSession.files[index];
    if (!item) {
      return;
    }
    item.status = status;
    if (progress !== undefined) {
      item.progress = progress;
    }
  }

  #applyLiveFileState(fileIndexByFile: WeakMap<File, number>, file: File, state: FileUploadLiveState) {
    const index = fileIndexByFile.get(file);
    if (index === undefined) {
      return;
    }
    this.#updateSessionFile(index, state.status, state.progress);
  }

  constructor() {
    eventManager.on({
      AuthLogout: () => this.resetState(),
    });
  }

  get isDirectoryPickerSupported(): boolean {
    return typeof indexedDB !== 'undefined' && typeof showDirectoryPicker === 'function';
  }

  resetState() {
    this.folders = [];
    this.#recordsById.clear();
    this.#loadedUserId = null;
    this.isSyncing = false;
    this.activeFolderId = null;
    this.progressMessage = '';
    this.uploadSession = null;
  }

  async load(force = false): Promise<void> {
    if (!this.isDirectoryPickerSupported) {
      return;
    }

    const userId = getCurrentUserId();
    if (!userId) {
      this.resetState();
      return;
    }

    if (this.#loadedUserId === userId && !force) {
      return;
    }

    this.isLoading = true;
    try {
      const records = await getAllFolderRecords(userId);
      this.#recordsById = new Map(records.map((record) => [record.id, record]));
      this.folders = records.map((record) => toSummary(record));
      this.#loadedUserId = userId;
    } finally {
      this.isLoading = false;
    }
  }

  async addFolder(): Promise<boolean> {
    if (typeof showDirectoryPicker !== 'function') {
      return false;
    }

    const userId = getCurrentUserId();
    if (!userId) {
      return false;
    }

    await this.load();

    let handle: DirectoryPickerHandle;
    try {
      handle = await showDirectoryPicker({ mode: 'read' });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return false;
      }
      throw error;
    }

    for (const existing of this.#recordsById.values()) {
      if (await existing.handle.isSameEntry(handle)) {
        toastManager.info(get(t)('folder_sync_already_added', { values: { name: handle.name } }));
        return false;
      }
    }

    const record: StoredFolderRecord = {
      id: crypto.randomUUID(),
      userId,
      name: handle.name,
      addedAt: Date.now(),
      lastSyncedAt: null,
      lastStats: null,
      handle,
    };

    await putFolderRecord(record);
    this.#recordsById.set(record.id, record);
    this.folders = [...this.folders, toSummary(record)];
    return true;
  }

  async removeFolder(folderId: string): Promise<void> {
    await this.load();
    if (!this.#recordsById.has(folderId)) {
      return;
    }
    await deleteFolderAndCache(folderId);
    this.#recordsById.delete(folderId);
    this.folders = this.folders.filter((folder) => folder.id !== folderId);
  }

  async clearFolderCache(folderId: string): Promise<void> {
    await this.load();
    if (!this.#recordsById.has(folderId)) {
      return;
    }
    await clearSyncedFilesCache(folderId);
    toastManager.info(get(t)('folder_sync_cache_cleared'));
  }

  async syncFolder(folderId: string): Promise<FolderSyncStats | null> {
    if (this.isSyncing) {
      return null;
    }

    await this.load();
    const record = this.#recordsById.get(folderId);
    if (!record) {
      return null;
    }

    this.isSyncing = true;
    this.activeFolderId = folderId;
    try {
      const stats = await this.#syncSingleRecord(record);
      if (stats) {
        this.#notifySummary(stats);
      }
      return stats;
    } finally {
      this.isSyncing = false;
      this.activeFolderId = null;
      this.progressMessage = '';
    }
  }

  async syncAllFolders(): Promise<FolderSyncStats | null> {
    if (this.isSyncing) {
      return null;
    }

    await this.load();
    const records = [...this.#recordsById.values()];
    if (records.length === 0) {
      return null;
    }

    this.isSyncing = true;
    const total: FolderSyncStats = { totalFound: 0, uploaded: 0, duplicates: 0, skippedCached: 0, errors: 0 };

    try {
      for (const record of records) {
        this.activeFolderId = record.id;
        const stats = await this.#syncSingleRecord(record);
        if (!stats) {
          continue;
        }
        total.totalFound += stats.totalFound;
        total.uploaded += stats.uploaded;
        total.duplicates += stats.duplicates;
        total.skippedCached += stats.skippedCached;
        total.errors += stats.errors;
      }

      this.#notifySummary(total);
      return total;
    } finally {
      this.isSyncing = false;
      this.activeFolderId = null;
      this.progressMessage = '';
    }
  }

  async syncOneTimeFolder(): Promise<FolderSyncStats | null> {
    if (this.isSyncing) {
      return null;
    }

    const mediaFiles = await pickFolderMediaFiles();
    if (mediaFiles.length === 0) {
      return null;
    }

    const translate = get(t);
    const firstPath = mediaFiles[0].webkitRelativePath || '';
    const rootName = firstPath.split(/[/\\]+/).find((segment) => segment.trim().length > 0) || translate('folders');
    const fileIndexByFile = new WeakMap<File, number>();
    const sessionFiles: FolderUploadFileItem[] = mediaFiles.map((file, index) => {
      fileIndexByFile.set(file, index);
      return {
        id: `${index}-${file.webkitRelativePath || file.name}`,
        relativePath: file.webkitRelativePath || file.name,
        fileName: file.name,
        size: file.size,
        status: 'pending',
        progress: 0,
      };
    });

    this.isSyncing = true;
    this.progressMessage = translate('folder_sync_checking_duplicates', {
      values: { checked: 0, total: mediaFiles.length },
    });
    this.uploadSession = {
      rootName,
      phase: 'hashing',
      structureVersion: 1,
      checkedFiles: 0,
      totalToCheck: mediaFiles.length,
      files: sessionFiles,
    };

    try {
      const outcomes = await checkAndUploadMediaBatch(mediaFiles, {
        onProgress: (checked, total) => {
          if (this.uploadSession) {
            this.uploadSession.checkedFiles = checked;
            this.uploadSession.totalToCheck = total;
          }
          this.progressMessage = translate('folder_sync_checking_duplicates', {
            values: { checked, total },
          });
        },
        onUploadPhaseStart: () => {
          if (this.uploadSession) {
            this.uploadSession.phase = 'uploading';
          }
          this.progressMessage = translate('folder_sync_uploading');
        },
        onFileStateChange: (file, state) => this.#applyLiveFileState(fileIndexByFile, file, state),
      });

      if (this.uploadSession) {
        this.uploadSession.phase = 'done';
      }

      const stats = summarizeOutcomes(outcomes, outcomes.length, 0);
      this.#notifySummary(stats);
      return stats;
    } finally {
      this.isSyncing = false;
      this.progressMessage = '';
    }
  }

  async #syncSingleRecord(record: StoredFolderRecord): Promise<FolderSyncStats | null> {
    const translate = get(t);
    const hasPermission = await ensureReadPermission(record.handle);
    if (!hasPermission) {
      toastManager.warning(translate('folder_sync_permission_denied', { values: { name: record.name } }));
      return null;
    }

    this.progressMessage = translate('folder_sync_scanning', { values: { name: record.name } });
    this.uploadSession = {
      rootName: record.name,
      phase: 'scanning',
      structureVersion: 0,
      checkedFiles: 0,
      totalToCheck: 0,
      files: [],
    };

    const extensions = uploadManager.getExtensions();
    const discoveredBuffer: FolderUploadFileItem[] = [];
    let lastFlushTime = performance.now();

    const flushDiscoveredBuffer = () => {
      if (!this.uploadSession || discoveredBuffer.length === 0) {
        return;
      }
      this.uploadSession.files.push(...discoveredBuffer);
      this.uploadSession.structureVersion++;
      discoveredBuffer.length = 0;
      lastFlushTime = performance.now();
    };

    const discovered = await collectMediaFiles(record.handle, extensions, '', (item) => {
      if (!this.uploadSession) {
        return;
      }
      const nextIndex = this.uploadSession.files.length + discoveredBuffer.length;
      discoveredBuffer.push({
        id: `${nextIndex}-${item.relativePath}`,
        relativePath: item.relativePath,
        fileName: item.file.name,
        size: item.file.size,
        status: 'pending',
        progress: 0,
      });
      if (performance.now() - lastFlushTime >= 100) {
        flushDiscoveredBuffer();
      }
    });
    flushDiscoveredBuffer();

    const cachedFiles = await getSyncedFilesByFolder(record.id);
    const pending: Array<{ file: File; relativePath: string }> = [];
    const fileIndexByFile = new WeakMap<File, number>();
    let skippedCached = 0;

    for (const [index, item] of discovered.entries()) {
      const cached = cachedFiles[item.relativePath];
      if (cached && cached.size === item.file.size && cached.lastModified === item.file.lastModified) {
        skippedCached++;
        this.#updateSessionFile(index, 'skipped', 100);
        continue;
      }
      fileIndexByFile.set(item.file, index);
      pending.push(item);
    }

    let outcomes: FileUploadOutcome[] = [];
    if (pending.length > 0) {
      if (this.uploadSession) {
        this.uploadSession.phase = 'hashing';
        this.uploadSession.checkedFiles = 0;
        this.uploadSession.totalToCheck = pending.length;
      }
      this.progressMessage = translate('folder_sync_checking_duplicates', {
        values: { checked: 0, total: pending.length },
      });

      const sourceFolderByFile = new SvelteMap<File, string>();
      for (const item of pending) {
        const folderName = extractTopLevelSubfolderName(item.relativePath, false);
        if (folderName) {
          sourceFolderByFile.set(item.file, folderName);
        }
      }
      outcomes = await checkAndUploadMediaBatch(
        pending.map((item) => item.file),
        {
          sourceFolderByFile,
          onProgress: (checked, total) => {
            if (this.uploadSession) {
              this.uploadSession.checkedFiles = checked;
              this.uploadSession.totalToCheck = total;
            }
            this.progressMessage = translate('folder_sync_checking_duplicates', {
              values: { checked, total },
            });
          },
          onUploadPhaseStart: () => {
            if (this.uploadSession) {
              this.uploadSession.phase = 'uploading';
            }
            this.progressMessage = translate('folder_sync_uploading');
          },
          onFileStateChange: (file, state) => this.#applyLiveFileState(fileIndexByFile, file, state),
        },
      );

      const now = Date.now();
      const toStore: StoredSyncedFileRecord[] = [];
      for (const [index, outcome] of outcomes.entries()) {
        if ((outcome.status !== 'uploaded' && outcome.status !== 'duplicate') || !outcome.assetId) {
          continue;
        }
        const source = pending[index];
        toStore.push({
          key: `${record.id}::${source.relativePath}`,
          folderId: record.id,
          relativePath: source.relativePath,
          size: source.file.size,
          lastModified: source.file.lastModified,
          assetId: outcome.assetId,
          syncedAt: now,
        });
      }
      await putSyncedFileRecords(toStore);
    }

    if (this.uploadSession) {
      this.uploadSession.phase = 'done';
    }

    const stats = summarizeOutcomes(outcomes, discovered.length, skippedCached);
    const updatedRecord: StoredFolderRecord = {
      ...record,
      lastSyncedAt: Date.now(),
      lastStats: stats,
    };

    await putFolderRecord(updatedRecord);
    this.#recordsById.set(updatedRecord.id, updatedRecord);
    this.folders = this.folders.map((folder) => (folder.id === updatedRecord.id ? toSummary(updatedRecord) : folder));
    return stats;
  }

  #notifySummary(stats: FolderSyncStats) {
    const translate = get(t);
    const existing = stats.duplicates + stats.skippedCached;
    toastManager.info(
      translate('folder_sync_summary', {
        values: {
          uploaded: stats.uploaded,
          existing,
          errors: stats.errors,
        },
      }),
    );
  }
}

export const folderSyncManager = new FolderSyncManager();
