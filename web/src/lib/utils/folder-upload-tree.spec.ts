import { buildFolderUploadTree, type FolderUploadFileItem } from '#lib/utils/folder-upload-tree.ts';
import { describe, expect, it } from 'vitest';

describe('buildFolderUploadTree', () => {
  it('groups nested game subfolders and aggregates file counts and bytes', () => {
    const items: FolderUploadFileItem[] = [
      {
        id: '1',
        relativePath: 'Videos/Counter-Strike 2/Highlights/clutch.mp4',
        fileName: 'clutch.mp4',
        size: 1000,
        status: 'uploaded',
        progress: 100,
      },
      {
        id: '2',
        relativePath: 'Videos/Counter-Strike 2/ace.mp4',
        fileName: 'ace.mp4',
        size: 2000,
        status: 'uploading',
        progress: 50,
      },
      {
        id: '3',
        relativePath: 'Videos/Valorant/round.mp4',
        fileName: 'round.mp4',
        size: 500,
        status: 'duplicate',
        progress: 100,
      },
    ];

    const tree = buildFolderUploadTree('Videos', items);

    expect(tree.name).toBe('Videos');
    expect(tree.totalFiles).toBe(3);
    expect(tree.completedFiles).toBe(2);
    expect(tree.uploadedFiles).toBe(1);
    expect(tree.duplicateFiles).toBe(1);
    expect(tree.activeFiles).toBe(1);
    expect(tree.totalBytes).toBe(3500);
    expect(tree.loadedBytes).toBe(2500);
    expect(tree.folders.map((folder) => folder.name)).toEqual(['Counter-Strike 2', 'Valorant']);
    expect(tree.folders[0].folders.map((folder) => folder.name)).toEqual(['Highlights']);
    expect(tree.folders[0].totalFiles).toBe(2);
    expect(tree.folders[0].completedFiles).toBe(1);
  });
});
