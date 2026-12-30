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

export interface FolderTreeScaffoldNode {
  name: string;
  path: string;
  folders: FolderTreeScaffoldNode[];
  fileIndices: number[];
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

const sortScaffold = (node: FolderTreeScaffoldNode, files: FolderUploadFileItem[]): FolderTreeScaffoldNode => {
  node.folders.sort((a, b) => a.name.localeCompare(b.name));
  node.fileIndices.sort((a, b) => files[a].fileName.localeCompare(files[b].fileName));
  for (const child of node.folders) {
    sortScaffold(child, files);
  }
  return node;
};

export const buildFolderUploadScaffold = (rootName: string, files: FolderUploadFileItem[]): FolderTreeScaffoldNode => {
  const root: FolderTreeScaffoldNode = {
    name: rootName,
    path: '',
    folders: [],
    fileIndices: [],
  };

  for (const [index, file] of files.entries()) {
    const cleanPath = normalizeRelativePathWithinRoot(file.relativePath || file.fileName, rootName);
    const segments = cleanPath.split('/').filter(Boolean);
    const folderSegments = segments.slice(0, -1);

    let current = root;
    let currentPath = '';
    for (const segment of folderSegments) {
      currentPath = currentPath ? `${currentPath}/${segment}` : segment;
      let child = current.folders.find((folder) => folder.name === segment);
      if (!child) {
        child = {
          name: segment,
          path: currentPath,
          folders: [],
          fileIndices: [],
        };
        current.folders.push(child);
      }
      current = child;
    }

    current.fileIndices.push(index);
  }

  return sortScaffold(root, files);
};

export const computeFolderTreeFromScaffold = (
  scaffold: FolderTreeScaffoldNode,
  files: FolderUploadFileItem[],
): FolderTreeNode => {
  const childNodes = scaffold.folders.map((child) => computeFolderTreeFromScaffold(child, files));
  const nodeFiles: FolderUploadFileItem[] = [];

  let totalFiles = 0;
  let completedFiles = 0;
  let uploadedFiles = 0;
  let duplicateFiles = 0;
  let skippedFiles = 0;
  let errorFiles = 0;
  let activeFiles = 0;
  let totalBytes = 0;
  let loadedBytes = 0;

  for (const child of childNodes) {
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

  for (const fileIndex of scaffold.fileIndices) {
    const file = files[fileIndex];
    if (!file) {
      continue;
    }
    nodeFiles.push(file);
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

  return {
    name: scaffold.name,
    path: scaffold.path,
    folders: childNodes,
    files: nodeFiles,
    totalFiles,
    completedFiles,
    uploadedFiles,
    duplicateFiles,
    skippedFiles,
    errorFiles,
    activeFiles,
    totalBytes,
    loadedBytes,
  };
};

export const buildFolderUploadTree = (rootName: string, files: FolderUploadFileItem[]): FolderTreeNode =>
  computeFolderTreeFromScaffold(buildFolderUploadScaffold(rootName, files), files);
