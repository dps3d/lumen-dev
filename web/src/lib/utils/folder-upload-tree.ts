export type FolderUploadFileStatus =
  'pending' | 'checking' | 'uploading' | 'uploaded' | 'duplicate' | 'skipped' | 'error';

export interface FolderUploadFileItem {
  id: string;
  relativePath: string;
  fileName: string;
  size: number;
  status: FolderUploadFileStatus;
  progress: number;
}

export interface FolderTreeNode {
  name: string;
  path: string;
  folders: FolderTreeNode[];
  files: FolderUploadFileItem[];
  totalFiles: number;
  completedFiles: number;
  uploadedFiles: number;
  duplicateFiles: number;
  skippedFiles: number;
  errorFiles: number;
  activeFiles: number;
  totalBytes: number;
  loadedBytes: number;
}

const isCompletedStatus = (status: FolderUploadFileStatus): boolean =>
  status === 'uploaded' || status === 'duplicate' || status === 'skipped' || status === 'error';

const isActiveStatus = (status: FolderUploadFileStatus): boolean => status === 'checking' || status === 'uploading';

export const computeFileLoadedBytes = (file: Pick<FolderUploadFileItem, 'size' | 'status' | 'progress'>): number => {
  if (isCompletedStatus(file.status)) {
    return file.size;
  }
  if (file.status === 'uploading') {
    const clamped = Math.max(0, Math.min(100, file.progress));
    return Math.round((file.size * clamped) / 100);
  }
  return 0;
};

const createEmptyNode = (name: string, path: string): FolderTreeNode => ({
  name,
  path,
  folders: [],
  files: [],
  totalFiles: 0,
  completedFiles: 0,
  uploadedFiles: 0,
  duplicateFiles: 0,
  skippedFiles: 0,
  errorFiles: 0,
  activeFiles: 0,
  totalBytes: 0,
  loadedBytes: 0,
});

const finalizeNode = (node: FolderTreeNode): FolderTreeNode => {
  node.folders.sort((a, b) => a.name.localeCompare(b.name));
  node.files.sort((a, b) => a.fileName.localeCompare(b.fileName));

  let totalFiles = 0;
  let completedFiles = 0;
  let uploadedFiles = 0;
  let duplicateFiles = 0;
  let skippedFiles = 0;
  let errorFiles = 0;
  let activeFiles = 0;
  let totalBytes = 0;
  let loadedBytes = 0;

  for (const child of node.folders) {
    finalizeNode(child);
    totalFiles += child.totalFiles;
    completedFiles += child.completedFiles;
    uploadedFiles += child.uploadedFiles;
    duplicateFiles += child.duplicateFiles;
    skippedFiles += child.skippedFiles;
    errorFiles += child.errorFiles;
    activeFiles += child.activeFiles;
    totalBytes += child.totalBytes;
    loadedBytes += child.loadedBytes;
  }

  for (const file of node.files) {
    totalFiles++;
    if (isCompletedStatus(file.status)) {
      completedFiles++;
    }
    switch (file.status) {
      case 'uploaded': {
        uploadedFiles++;
        break;
      }
      case 'duplicate': {
        duplicateFiles++;
        break;
      }
      case 'skipped': {
        skippedFiles++;
        break;
      }
      case 'error': {
        errorFiles++;
        break;
      }
      case 'pending':
      case 'checking':
      case 'uploading': {
        break;
      }
    }
    if (isActiveStatus(file.status)) {
      activeFiles++;
    }
    totalBytes += file.size;
    loadedBytes += computeFileLoadedBytes(file);
  }

  node.totalFiles = totalFiles;
  node.completedFiles = completedFiles;
  node.uploadedFiles = uploadedFiles;
  node.duplicateFiles = duplicateFiles;
  node.skippedFiles = skippedFiles;
  node.errorFiles = errorFiles;
  node.activeFiles = activeFiles;
  node.totalBytes = totalBytes;
  node.loadedBytes = loadedBytes;

  return node;
};

export const normalizeRelativePathWithinRoot = (rawPath: string, rootName: string): string => {
  const segments = rawPath
    .split(/[/\\]+/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== '.');

  if (segments.length > 1 && segments[0] === rootName) {
    return segments.slice(1).join('/');
  }
  return segments.join('/');
};

export const buildFolderUploadTree = (rootName: string, files: FolderUploadFileItem[]): FolderTreeNode => {
  const root = createEmptyNode(rootName, '');

  for (const file of files) {
    const cleanPath = normalizeRelativePathWithinRoot(file.relativePath || file.fileName, rootName);
    const segments = cleanPath.split('/').filter(Boolean);
    const folderSegments = segments.slice(0, -1);

    let current = root;
    let currentPath = '';
    for (const segment of folderSegments) {
      currentPath = currentPath ? `${currentPath}/${segment}` : segment;
      let child = current.folders.find((folder) => folder.name === segment);
      if (!child) {
        child = createEmptyNode(segment, currentPath);
        current.folders.push(child);
      }
      current = child;
    }

    current.files.push(file);
  }

  return finalizeNode(root);
};
