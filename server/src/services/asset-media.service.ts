import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import sanitize from 'sanitize-filename';
import { StorageCore } from 'src/cores/storage.core.js';
import { Asset, AuthSharedLink } from 'src/database.js';
import { OnEvent } from 'src/decorators.js';
import {
  AssetAudioTrackResponseDto,
  AssetBulkUploadCheckResponseDto,
  AssetMediaResponseDto,
  AssetMediaStatus,
  AssetRejectReason,
  AssetUploadAction,
} from 'src/dtos/asset-media-response.dto.js';
import {
  AssetBulkUploadCheckDto,
  AssetMediaCreateDto,
  AssetMediaOptionsDto,
  AssetMediaSize,
  UploadFieldName,
} from 'src/dtos/asset-media.dto.js';
import { AssetDownloadOriginalDto } from 'src/dtos/asset.dto.js';
import { AuthDto, isEditedOnly, isMetadataHidden } from 'src/dtos/auth.dto.js';
import {
  AssetFileType,
  AssetType,
  AssetVisibility,
  CacheControl,
  ChecksumAlgorithm,
  JobName,
  Permission,
  StorageFolder,
} from 'src/enum.js';
import { AuthRequest } from 'src/middleware/auth.guard.js';
import type { ArgOf } from 'src/repositories/event.repository.js';
import { BaseService } from 'src/services/base.service.js';
import type { AudioStreamInfo, UploadFile, UploadRequest } from 'src/types.js';
import { requireUploadAccess } from 'src/utils/access.js';
import { asUploadRequest, onBeforeLink } from 'src/utils/asset.util.js';
import { isAssetChecksumConstraint } from 'src/utils/database.js';
import {
  ImmichFileResponse,
  getDownloadFile,
  getFileNameWithoutExtension,
  getFilenameExtension,
} from 'src/utils/file.js';
import { mimeTypes } from 'src/utils/mime-types.js';
import { fromChecksum } from 'src/utils/request.js';

export interface AssetMediaRedirectResponse {
  targetSize: AssetMediaSize | 'original';
}

@Injectable()
export class AssetMediaService extends BaseService {
  private static readonly AUDIO_PROBE_CACHE_TTL_MS = 10 * 60 * 1000;
  private static readonly AUDIO_PROBE_CACHE_MAX_SIZE = 500;
  private static readonly MAX_CONCURRENT_AUDIO_EXTRACTIONS = 2;
  private static readonly MAX_QUEUED_AUDIO_EXTRACTIONS = 32;
  private static readonly MAX_BATCHED_AUDIO_TRACKS = 6;
  private activeAudioExtractions = 0;
  private audioExtractionWaiters: Array<() => void> = [];
  private pendingAudioExtractions = new Map<string, Promise<void>>();
  private audioStreamsCache = new Map<
    string,
    { expiresAt: number; originalPath: string; streams: AudioStreamInfo[] }
  >();

  @OnEvent({ name: 'AssetDelete' })
  async onAssetDelete({ assetId, userId }: ArgOf<'AssetDelete'>): Promise<void> {
    this.audioStreamsCache.delete(assetId);
    await this.storageRepository.unlinkDir(StorageCore.getAudioTrackFolder({ id: assetId, ownerId: userId }), {
      recursive: true,
      force: true,
    });
  }

  async getUploadAssetIdByChecksum(auth: AuthDto, checksum?: string): Promise<AssetMediaResponseDto | undefined> {
    if (!checksum) {
      return;
    }

    await this.requireAccess({ auth, permission: Permission.AssetUpload, ids: [auth.user.id] });

    const assetId = await this.assetRepository.getUploadAssetIdByChecksum(auth.user.id, fromChecksum(checksum));
    if (!assetId) {
      return;
    }

    return { id: assetId, status: AssetMediaStatus.DUPLICATE };
  }

  canUploadFile({ auth, fieldName, file, body }: UploadRequest): true {
    requireUploadAccess(auth);

    const filename = body.filename || file.originalName;

    switch (fieldName) {
      case UploadFieldName.ASSET_DATA: {
        if (mimeTypes.isAsset(filename)) {
          return true;
        }
        break;
      }

      case UploadFieldName.SIDECAR_DATA: {
        if (mimeTypes.isSidecar(filename)) {
          return true;
        }
        break;
      }

      case UploadFieldName.PROFILE_DATA: {
        if (mimeTypes.isProfile(filename)) {
          return true;
        }
        break;
      }
    }

    this.logger.error(`Unsupported file type ${filename}`);
    throw new BadRequestException(`Unsupported file type ${filename}`);
  }

  getUploadFilename({ auth, fieldName, file, body }: UploadRequest): string {
    requireUploadAccess(auth);

    const extension = getFilenameExtension(body.filename || file.originalName);
    const lookup = {
      [UploadFieldName.ASSET_DATA]: extension,
      [UploadFieldName.SIDECAR_DATA]: '.xmp',
      [UploadFieldName.PROFILE_DATA]: extension,
    };

    return sanitize(`${file.uuid}${lookup[fieldName]}`);
  }

  getUploadFolder({ auth, fieldName, file }: UploadRequest): string {
    auth = requireUploadAccess(auth);

    let folder = StorageCore.getNestedFolder(StorageFolder.Upload, auth.user.id, file.uuid);
    if (fieldName === UploadFieldName.PROFILE_DATA) {
      folder = StorageCore.getFolderLocation(StorageFolder.Profile, auth.user.id);
    }

    this.storageRepository.mkdirSync(folder);

    return folder;
  }

  async onUploadError(request: AuthRequest, file: Express.Multer.File) {
    const uploadFilename = this.getUploadFilename(asUploadRequest(request, file));
    const uploadFolder = this.getUploadFolder(asUploadRequest(request, file));
    const uploadPath = `${uploadFolder}/${uploadFilename}`;

    await this.jobRepository.queue({ name: JobName.FileDelete, data: { files: [uploadPath] } });
  }

  async uploadAsset(
    auth: AuthDto,
    dto: AssetMediaCreateDto,
    file: UploadFile,
    sidecarFile?: UploadFile,
  ): Promise<AssetMediaResponseDto> {
    let asset: Asset | undefined;
    try {
      await this.requireAccess({
        auth,
        permission: Permission.AssetUpload,
        // do not need an id here, but the interface requires it
        ids: [auth.user.id],
      });

      this.requireQuota(auth, file.size);

      if (dto.livePhotoVideoId) {
        if (auth.sharedLink) {
          const ids = new Set([dto.livePhotoVideoId]);
          const [assetIds1, assetIds2] = await Promise.all([
            this.accessRepository.asset.checkSharedLinkAccess(auth.sharedLink.id, ids),
            this.accessRepository.asset.checkOwnerAccess(auth.user.id, ids, false),
          ]);

          if (!assetIds1.intersection(assetIds2).has(dto.livePhotoVideoId)) {
            throw new BadRequestException(`Not found or no ${Permission.AssetUpdate} permission`);
          }
        } else {
          await this.requireAccess({ auth, permission: Permission.AssetUpdate, ids: [dto.livePhotoVideoId] });
        }
        await onBeforeLink(
          { asset: this.assetRepository, event: this.eventRepository },
          { userId: auth.user.id, livePhotoVideoId: dto.livePhotoVideoId },
        );
      }

      asset = await this.assetRepository.create({
        ownerId: auth.user.id,
        libraryId: null,

        checksum: file.checksum,
        checksumAlgorithm: ChecksumAlgorithm.sha1File,
        originalPath: file.originalPath,

        fileCreatedAt: dto.fileCreatedAt,
        fileModifiedAt: dto.fileModifiedAt,
        localDateTime: dto.fileCreatedAt,

        type: mimeTypes.assetType(file.originalPath),
        isFavorite: dto.isFavorite,
        duration: dto.duration || null,
        visibility: dto.visibility ?? AssetVisibility.Timeline,
        livePhotoVideoId: dto.livePhotoVideoId,
        originalFileName: dto.filename || file.originalName,
      });

      if (dto.metadata?.length) {
        await this.assetRepository.upsertMetadata(asset.id, dto.metadata);
      }

      if (sidecarFile) {
        await this.assetRepository.upsertFile({
          assetId: asset.id,
          path: sidecarFile.originalPath,
          type: AssetFileType.Sidecar,
        });
        await this.storageRepository.utimes(sidecarFile.originalPath, new Date(), new Date(dto.fileModifiedAt));
      }
      await this.storageRepository.utimes(file.originalPath, new Date(), new Date(dto.fileModifiedAt));
      await this.assetRepository.upsertExif({
        exif: { assetId: asset.id, fileSizeInByte: file.size },
        lockedPropertiesBehavior: 'override',
      });

      await this.jobRepository.queue({ name: JobName.AssetExtractMetadata, data: { id: asset.id, source: 'upload' } });

      if (auth.sharedLink) {
        await this.addToSharedLink(auth.sharedLink, asset.id);
      }

      await this.eventRepository.emit('AssetCreate', { asset, file });

      return { id: asset.id, status: AssetMediaStatus.CREATED };
    } catch (error: any) {
      // clean up files
      await this.jobRepository.queue({
        name: JobName.FileDelete,
        data: { files: [file.originalPath, sidecarFile?.originalPath] },
      });

      // handle duplicates with a success response
      if (isAssetChecksumConstraint(error)) {
        const duplicateId = await this.assetRepository.getUploadAssetIdByChecksum(auth.user.id, file.checksum);
        if (!duplicateId) {
          this.logger.error(`Error locating duplicate for checksum constraint`);
          throw new InternalServerErrorException();
        }

        if (auth.sharedLink) {
          await this.addToSharedLink(auth.sharedLink, duplicateId);
        }

        this.logger.debug(`Duplicate asset upload rejected: existing asset ${duplicateId}`);
        return { status: AssetMediaStatus.DUPLICATE, id: duplicateId };
      }

      // clean up the asset row if one was created
      if (asset) {
        await this.assetRepository.remove({ id: asset.id });
      }

      this.logger.error(`Error uploading file ${error}`, error?.stack);
      throw error;
    }
  }

  async downloadOriginal(auth: AuthDto, id: string, dto: AssetDownloadOriginalDto): Promise<ImmichFileResponse> {
    await this.requireAccess({ auth, permission: Permission.AssetDownload, ids: [id] });

    const config = await this.getConfig({ withCache: true });

    const asset = await this.assetRepository.getForOriginal(id, isEditedOnly(auth, dto.edited));
    const { path, name, extension } = getDownloadFile(asset, config);

    return new ImmichFileResponse({
      path,
      fileName: name + extension,
      contentType: mimeTypes.lookup(path),
      cacheControl: CacheControl.PrivateWithCache,
    });
  }

  async viewThumbnail(
    auth: AuthDto,
    id: string,
    dto: AssetMediaOptionsDto,
  ): Promise<ImmichFileResponse | AssetMediaRedirectResponse> {
    await this.requireAccess({ auth, permission: Permission.AssetView, ids: [id] });

    const edited = isEditedOnly(auth, dto.edited);
    const size = (dto.size ?? AssetMediaSize.THUMBNAIL) as unknown as AssetFileType;
    const { originalPath, originalFileName, path } = await this.assetRepository.getForThumbnail(id, size, edited);

    if (size === AssetFileType.FullSize && mimeTypes.isWebSupportedImage(originalPath) && !edited) {
      // use original file for web supported images
      return { targetSize: 'original' };
    }

    if (dto.size === AssetMediaSize.FULLSIZE && !path) {
      // downgrade to preview if fullsize is not available.
      // e.g. disabled or not yet (re)generated
      return { targetSize: AssetMediaSize.PREVIEW };
    }

    if (!path) {
      throw new NotFoundException('Asset media not found');
    }

    const fileNameBase = isMetadataHidden(auth) ? id : getFileNameWithoutExtension(originalFileName);
    const fileName = `${fileNameBase}_${size}${getFilenameExtension(path)}`;

    return new ImmichFileResponse({
      fileName,
      path,
      contentType: mimeTypes.lookup(path),
      cacheControl: CacheControl.PrivateWithCache,
    });
  }

  async playbackVideo(auth: AuthDto, id: string): Promise<ImmichFileResponse> {
    await this.requireAccess({ auth, permission: Permission.AssetView, ids: [id] });

    const asset = await this.assetRepository.getForVideo(id);

    if (!asset) {
      throw new NotFoundException('Asset not found or asset is not a video');
    }

    const filepath = asset.encodedVideoPath || asset.originalPath;

    return new ImmichFileResponse({
      path: filepath,
      contentType: mimeTypes.lookup(filepath),
      cacheControl: CacheControl.PrivateWithCache,
    });
  }

  async getVideoAudioTracks(auth: AuthDto, id: string): Promise<AssetAudioTrackResponseDto[]> {
    await this.requireAccess({ auth, permission: Permission.AssetView, ids: [id] });

    const asset = await this.assetRepository.getById(id);
    if (!asset || asset.type !== AssetType.Video) {
      throw new NotFoundException('Asset not found or asset is not a video');
    }

    const audioStreams = await this.getProbedAudioStreams(asset);
    const sortedStreams = [...audioStreams].sort((a, b) => a.index - b.index);
    const primaryStreamIndex = (sortedStreams.find((stream) => stream.isDefault) ?? sortedStreams[0])?.index;
    const hideMetadata = isMetadataHidden(auth);

    return sortedStreams.map((stream, trackIndex) => ({
      trackIndex,
      streamIndex: stream.index,
      codec: stream.codecName,
      channels: stream.channels ?? null,
      channelLayout: stream.channelLayout ?? null,
      language: hideMetadata ? null : (stream.language ?? null),
      title: hideMetadata ? null : (stream.title ?? null),
      isDefault: stream.index === primaryStreamIndex,
    }));
  }

  async streamVideoAudioTrack(auth: AuthDto, id: string, trackIndex: number): Promise<ImmichFileResponse> {
    await this.requireAccess({ auth, permission: Permission.AssetView, ids: [id] });

    const asset = await this.assetRepository.getById(id);
    if (!asset || asset.type !== AssetType.Video) {
      throw new NotFoundException('Asset not found or asset is not a video');
    }

    const audioStreams = await this.getProbedAudioStreams(asset);
    const sortedStreams = [...audioStreams].sort((a, b) => a.index - b.index);
    const targetStream = sortedStreams[trackIndex];
    if (!targetStream) {
      throw new NotFoundException('Audio track not found');
    }

    const cachedPath = StorageCore.getAudioTrackPath(asset, targetStream.index);
    if (!(await this.storageRepository.checkFileExists(cachedPath))) {
      const canBatchAllStreams =
        sortedStreams.length > 1 && sortedStreams.length <= AssetMediaService.MAX_BATCHED_AUDIO_TRACKS;
      const extractionKey = canBatchAllStreams ? `asset:${asset.id}` : cachedPath;
      let extraction = this.pendingAudioExtractions.get(extractionKey);
      if (!extraction) {
        extraction = this.withAudioExtractionSlot(async () => {
          const candidateStreams = canBatchAllStreams ? sortedStreams : [targetStream];
          const missingStreams: Array<{ stream: AudioStreamInfo; finalPath: string; tempPath: string }> = [];

          for (const stream of candidateStreams) {
            const finalPath = StorageCore.getAudioTrackPath(asset, stream.index);
            if (await this.storageRepository.checkFileExists(finalPath)) {
              continue;
            }
            this.storageCore.ensureFolders(finalPath);
            missingStreams.push({
              stream,
              finalPath,
              tempPath: `${finalPath}.${this.cryptoRepository.randomUUID()}.tmp.m4a`,
            });
          }

          if (missingStreams.length === 0) {
            return;
          }

          try {
            if (missingStreams.length === 1) {
              await this.mediaRepository.extractAudioTrack(
                asset.originalPath,
                missingStreams[0].tempPath,
                missingStreams[0].stream,
              );
            } else {
              await this.mediaRepository.extractAudioTracks(
                asset.originalPath,
                missingStreams.map(({ tempPath, stream }) => ({ output: tempPath, stream })),
              );
            }

            for (const item of missingStreams) {
              await this.storageRepository.rename(item.tempPath, item.finalPath);
            }
          } catch (error) {
            await Promise.allSettled(missingStreams.map((item) => this.storageRepository.unlink(item.tempPath)));
            throw error;
          }
        }).finally(() => {
          this.pendingAudioExtractions.delete(extractionKey);
        });
        this.pendingAudioExtractions.set(extractionKey, extraction);
      }

      await extraction;
    }

    return new ImmichFileResponse({
      path: cachedPath,
      contentType: 'audio/mp4',
      cacheControl: CacheControl.PrivateWithCache,
    });
  }

  private async getProbedAudioStreams(asset: { id: string; originalPath: string }): Promise<AudioStreamInfo[]> {
    const now = Date.now();
    const cached = this.audioStreamsCache.get(asset.id);
    if (cached && cached.originalPath === asset.originalPath && cached.expiresAt > now) {
      return cached.streams;
    }

    const { audioStreams } = await this.mediaRepository.probe(asset.originalPath);
    if (this.audioStreamsCache.size >= AssetMediaService.AUDIO_PROBE_CACHE_MAX_SIZE) {
      const oldestKey = this.audioStreamsCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.audioStreamsCache.delete(oldestKey);
      }
    }

    this.audioStreamsCache.set(asset.id, {
      expiresAt: now + AssetMediaService.AUDIO_PROBE_CACHE_TTL_MS,
      originalPath: asset.originalPath,
      streams: audioStreams,
    });
    return audioStreams;
  }

  private async withAudioExtractionSlot<T>(task: () => Promise<T>): Promise<T> {
    if (this.activeAudioExtractions >= AssetMediaService.MAX_CONCURRENT_AUDIO_EXTRACTIONS) {
      if (this.audioExtractionWaiters.length >= AssetMediaService.MAX_QUEUED_AUDIO_EXTRACTIONS) {
        throw new ServiceUnavailableException('Too many concurrent audio extractions');
      }
      await new Promise<void>((resolve) => {
        this.audioExtractionWaiters.push(resolve);
      });
    }

    this.activeAudioExtractions++;
    try {
      return await task();
    } finally {
      this.activeAudioExtractions--;
      const next = this.audioExtractionWaiters.shift();
      next?.();
    }
  }

  async bulkUploadCheck(auth: AuthDto, dto: AssetBulkUploadCheckDto): Promise<AssetBulkUploadCheckResponseDto> {
    const checksums: Buffer[] = dto.assets.map((asset) => fromChecksum(asset.checksum));
    const results = await this.assetRepository.getByChecksums(auth.user.id, checksums);
    const checksumMap: Record<string, { id: string; isTrashed: boolean }> = {};

    for (const { id, deletedAt, checksum } of results) {
      checksumMap[checksum.toString('hex')] = { id, isTrashed: !!deletedAt };
    }

    return {
      results: dto.assets.map(({ id, checksum }) => {
        const duplicate = checksumMap[fromChecksum(checksum).toString('hex')];
        if (duplicate) {
          return {
            id,
            action: AssetUploadAction.REJECT,
            reason: AssetRejectReason.DUPLICATE,
            assetId: duplicate.id,
            isTrashed: duplicate.isTrashed,
          };
        }

        return {
          id,
          action: AssetUploadAction.ACCEPT,
        };
      }),
    };
  }

  private async addToSharedLink(sharedLink: AuthSharedLink, assetId: string) {
    if (!sharedLink.albumId) {
      await this.sharedLinkRepository.addAssets(sharedLink.id, [assetId]);
      return;
    }

    const album = await this.albumRepository.getById(sharedLink.albumId);
    if (!album) {
      return;
    }

    await this.albumRepository.addAssetIds(album.id, [assetId]);
    const userIds = album.albumUsers.map(({ user }) => user.id);
    await this.eventRepository.emit('AlbumUpdate', {
      id: album.id,
      userIds,
      recipientIds: userIds,
    });
  }

  private requireQuota(auth: AuthDto, size: number) {
    if (auth.user.quotaSizeInBytes !== null && auth.user.quotaSizeInBytes < auth.user.quotaUsageInBytes + size) {
      throw new BadRequestException('Quota has been exceeded!');
    }
  }
}
