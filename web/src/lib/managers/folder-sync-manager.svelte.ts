import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { uploadManager } from '#lib/managers/upload-manager.svelte.ts';
import {
  checkAndUploadMediaBatch,
  extractTopLevelSubfolderName,
  isSupportedMediaFile,
  openFolderUploadDialog,
  type FileUploadOutcome,
} from '#lib/utils/file-uploader.ts';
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
): Promise<Array<{ file: File; relativePath: string }>> => {
  const results: Array<{ file: File; relativePath: string }> = [];

  for await (const entry of directoryHandle.values()) {
    const entryPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === 'directory') {
      if (IGNORED_DIRECTORY_NAMES.has(entry.name.toLowerCase())) {
        continue;
      }
      const nested = await collectMediaFiles(entry, extensions, entryPath);
      results.push(...nested);
    } else if (entry.kind === 'file') {
      const lowerName = entry.name.toLowerCase();
      if (extensions.every((extension) => !lowerName.endsWith(extension))) {
        continue;
      }
      const file = await entry.getFile();
      if (isSupportedMediaFile(file, extensions)) {
        results.push({ file, relativePath: entryPath });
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

  #loadedUserId: string | null = null;
  #recordsById = new Map<string, StoredFolderRecord>();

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

    this.isSyncing = true;
    this.progressMessage = get(t)('folder_sync_uploading');
    try {
      const outcomes = await openFolderUploadDialog();
      if (outcomes.length === 0) {
        return null;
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
    const extensions = uploadManager.getExtensions();
    const discovered = await collectMediaFiles(record.handle, extensions);
    const cachedFiles = await getSyncedFilesByFolder(record.id);

    const pending: Array<{ file: File; relativePath: string }> = [];
    let skippedCached = 0;

    for (const item of discovered) {
      const cached = cachedFiles[item.relativePath];
      if (cached && cached.size === item.file.size && cached.lastModified === item.file.lastModified) {
        skippedCached++;
        continue;
      }
      pending.push(item);
    }

    let outcomes: FileUploadOutcome[] = [];
    if (pending.length > 0) {
      this.progressMessage = translate('folder_sync_uploading');
      const sourceFolderByFile = new SvelteMap<File, string>();
      for (const item of pending) {
        const folderName = extractTopLevelSubfolderName(item.relativePath, false);
        if (folderName) {
          sourceFolderByFile.set(item.file, folderName);
        }
      }
      outcomes = await checkAndUploadMediaBatch(
        pending.map((item) => item.file),
        { sourceFolderByFile },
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
