import { BadRequestException, Injectable } from '@nestjs/common';
import { OnEvent } from 'src/decorators.js';
import {
  AddUsersDto,
  AlbumResponseDto,
  AlbumStatisticsResponseDto,
  AlbumsAddAssetsDto,
  AlbumsAddAssetsResponseDto,
  CreateAlbumDto,
  GetAlbumsDto,
  MapAlbumDto,
  UpdateAlbumDto,
  UpdateAlbumUserDto,
  mapAlbum,
} from 'src/dtos/album.dto.js';
import { BulkIdErrorReason, BulkIdResponseDto, BulkIdsDto } from 'src/dtos/asset-ids.response.dto.js';
import { AuthDto, isMetadataHidden } from 'src/dtos/auth.dto.js';
import { MapMarkerResponseDto } from 'src/dtos/map.dto.js';
import { AlbumUserRole, AssetVisibility, ImmichWorker, Permission, SystemMetadataKey } from 'src/enum.js';
import { AlbumAssetCount } from 'src/repositories/album.repository.js';
import type { ArgOf } from 'src/repositories/event.repository.js';
import { Resource } from 'src/resource-paths.js';
import { BaseService } from 'src/services/base.service.js';
import { addAssets, removeAssets } from 'src/utils/asset.util.js';
import { asDateTimeString } from 'src/utils/date.js';
import {
  LUMEN_CLIPS_ALBUM_KEY,
  LUMEN_CLIP_GAME_KEY_PREFIX,
  LUMEN_UPLOAD_CONTEXT_METADATA_KEY,
  LumenAutoAlbumCategory,
  LumenAutoAlbumTarget,
  classifyLumenAsset,
  getLumenAutoAlbumCategoryFromKey,
} from 'src/utils/lumen-categorizer.js';
import { findOrFail } from 'src/utils/misc.js';
import { getPreferences } from 'src/utils/preferences.js';

const LUMEN_AUTO_ALBUMS_SCHEMA_VERSION = 2;

const getUserIds = (album: { albumUsers: { user: { id: string } }[] }) => album.albumUsers.map(({ user }) => user.id);

const mapAlbumMetadata = (metadata?: AlbumAssetCount) => ({
  startDate: asDateTimeString(metadata?.startDate ?? undefined),
  endDate: asDateTimeString(metadata?.endDate ?? undefined),
  assetCount: metadata?.assetCount ?? 0,
  // lastModifiedAssetTimestamp is only used in mobile app, please remove if not need
  lastModifiedAssetTimestamp: asDateTimeString(metadata?.lastModifiedAssetTimestamp ?? undefined),
});

@Injectable()
export class AlbumService extends BaseService {
  async getStatistics(auth: AuthDto): Promise<AlbumStatisticsResponseDto> {
    const [owned, shared, notShared] = await Promise.all([
      this.albumRepository.getAll(auth.user.id, { isOwned: true }),
      this.albumRepository.getAll(auth.user.id, { isShared: true }),
      this.albumRepository.getAll(auth.user.id, { isOwned: true, isShared: false }),
    ]);

    return {
      owned: owned.length,
      shared: shared.length,
      notShared: notShared.length,
    };
  }

  async getAll({ user: { id: ownerId } }: AuthDto, { assetId, ...rest }: GetAlbumsDto): Promise<AlbumResponseDto[]> {
    await this.albumRepository.updateThumbnails();

    const albums = assetId
      ? await this.albumRepository.getByAssetId(ownerId, assetId)
      : await this.albumRepository.getAll(ownerId, rest);

    if (albums.length === 0) {
      return [];
    }

    const results = await this.albumRepository.getMetadataForIds(albums.map((album) => album.id));
    const albumMetadata: Record<string, AlbumAssetCount> = {};
    for (const metadata of results) {
      albumMetadata[metadata.albumId] = metadata;
    }

    const autoAlbumCategories = await this.getOwnerAutoAlbumCategories(ownerId);

    return albums.map((album) => ({
      ...mapAlbum(album),
      sharedLinks: undefined,
      ...mapAlbumMetadata(albumMetadata[album.id]),
      lumenCategory: autoAlbumCategories.get(album.id),
    }));
  }

  async get(auth: AuthDto, id: string): Promise<AlbumResponseDto> {
    await this.requireAccess({ auth, permission: Permission.AlbumRead, ids: [id] });
    await this.albumRepository.updateThumbnails();
    const album = await this.findOrFail(id, auth.user.id);

    const hasSharedUsers = album.albumUsers && album.albumUsers.length > 1;
    const hasSharedLink = album.sharedLinks && album.sharedLinks.length > 0;
    const isShared = hasSharedUsers || hasSharedLink;
    const autoAlbumCategories = auth.sharedLink ? undefined : await this.getOwnerAutoAlbumCategories(auth.user.id);

    return {
      ...(await this.mapWithMetadata(album, auth)),
      contributorCounts:
        isShared && !auth.sharedLink ? await this.albumRepository.getContributorCounts(album.id) : undefined,
      lumenCategory: autoAlbumCategories?.get(album.id),
    };
  }

  async getMapMarkers(auth: AuthDto, id: string): Promise<MapMarkerResponseDto[]> {
    await this.requireAccess({ auth, permission: Permission.AlbumRead, ids: [id] });

    if (isMetadataHidden(auth)) {
      return [];
    }

    return this.mapRepository.getAlbumMapMarkers(id);
  }

  async create(auth: AuthDto, dto: CreateAlbumDto): Promise<AlbumResponseDto> {
    const albumUsers = (dto.albumUsers || []).filter(({ userId }) => userId !== auth.user.id);

    for (const { userId } of albumUsers) {
      const exists = await this.userRepository.get(userId, {});
      if (!exists) {
        this.logger.debug('Album creation failed: user not found');
        throw new BadRequestException('Invalid user');
      }
    }

    const allowedAssetIdsSet = await this.checkAccess({
      auth,
      permission: Permission.AssetShare,
      ids: dto.assetIds || [],
    });
    const assetIds = [...allowedAssetIdsSet].map((id) => id);

    const userMetadata = await this.userRepository.getMetadata(auth.user.id);

    const album = await this.albumRepository.create(
      {
        albumName: dto.albumName,
        description: dto.description,
        albumThumbnailAssetId: assetIds[0] || null,
        order: getPreferences(userMetadata).albums.defaultAssetOrder,
      },
      assetIds,
      [{ userId: auth.user.id, role: AlbumUserRole.Owner }, ...albumUsers],
      auth.user.id,
    );
    this.resourceRepository.send({
      userIds: [auth.user.id, ...albumUsers.map(({ userId }) => userId)],
      changed: [Resource.albums()],
    });

    for (const { userId } of albumUsers) {
      await this.eventRepository.emit('AlbumInvite', { id: album.id, userId, senderName: auth.user.name });
    }

    return this.mapWithMetadata(album);
  }

  async update(auth: AuthDto, id: string, dto: UpdateAlbumDto): Promise<AlbumResponseDto> {
    await this.requireAccess({ auth, permission: Permission.AlbumUpdate, ids: [id] });

    const album = await this.findOrFail(id, auth.user.id);

    if (dto.albumThumbnailAssetId) {
      const results = await this.albumRepository.getAssetIds(id, [dto.albumThumbnailAssetId]);
      if (results.size === 0) {
        throw new BadRequestException('Invalid album thumbnail');
      }
    }
    const updatedAlbum = await this.albumRepository.update(
      album.id,
      {
        id: album.id,
        albumName: dto.albumName,
        description: dto.description,
        albumThumbnailAssetId: dto.albumThumbnailAssetId,
        isActivityEnabled: dto.isActivityEnabled,
        order: dto.order,
      },
      auth.user.id,
    );
    this.resourceRepository.send({ userIds: getUserIds(album), changed: [Resource.album({ id })] });

    return this.mapWithMetadata(updatedAlbum);
  }

  async delete(auth: AuthDto, id: string): Promise<void> {
    await this.requireAccess({ auth, permission: Permission.AlbumDelete, ids: [id] });
    const album = await this.findOrFail(id, auth.user.id);

    await this.albumRepository.delete(id);
    this.resourceRepository.send({
      userIds: getUserIds(album),
      changed: [Resource.albumStatistics()],
      deleted: [Resource.album({ id })],
    });
    for (const [userId, sharedLinks] of Map.groupBy(album.sharedLinks, ({ userId }) => userId)) {
      this.resourceRepository.send({
        userIds: [userId],
        deleted: sharedLinks.map((link) => Resource.sharedLink(link)),
      });
    }
  }

  async addAssets(auth: AuthDto, id: string, dto: BulkIdsDto): Promise<BulkIdResponseDto[]> {
    const album = await this.findOrFail(id, auth.user.id);
    await this.requireAccess({ auth, permission: Permission.AlbumAssetCreate, ids: [id] });

    const results = await addAssets(
      auth,
      { access: this.accessRepository, bulk: this.albumRepository },
      { parentId: id, assetIds: dto.ids, permission: Permission.AssetShare },
    );

    const { id: firstNewAssetId } = results.find(({ success }) => success) || {};
    if (firstNewAssetId) {
      await this.albumRepository.update(
        id,
        {
          id,
          updatedAt: new Date(),
          albumThumbnailAssetId: album.albumThumbnailAssetId ?? firstNewAssetId,
        },
        auth.user.id,
      );

      const userIds = getUserIds(album);
      this.resourceRepository.send({ userIds, changed: [Resource.album({ id })] });
      const recipientIds = userIds.filter((userId) => userId !== auth.user.id);
      await this.eventRepository.emit('AlbumUpdate', { id, userIds, recipientIds });
    }

    return results;
  }

  async addAssetsToAlbums(auth: AuthDto, dto: AlbumsAddAssetsDto): Promise<AlbumsAddAssetsResponseDto> {
    const results: AlbumsAddAssetsResponseDto = {
      success: false,
      error: BulkIdErrorReason.DUPLICATE,
    };

    const allowedAlbumIds = await this.checkAccess({
      auth,
      permission: Permission.AlbumAssetCreate,
      ids: dto.albumIds,
    });
    if (allowedAlbumIds.size === 0) {
      results.error = BulkIdErrorReason.NO_PERMISSION;
      return results;
    }

    const allowedAssetIds = await this.checkAccess({ auth, permission: Permission.AssetShare, ids: dto.assetIds });
    if (allowedAssetIds.size === 0) {
      results.error = BulkIdErrorReason.NO_PERMISSION;
      return results;
    }

    const albumAssetValues: { albumId: string; assetId: string }[] = [];
    const events: { id: string; userIds: string[]; recipientIds: string[] }[] = [];
    for (const albumId of allowedAlbumIds) {
      const existingAssetIds = await this.albumRepository.getAssetIds(albumId, [...allowedAssetIds]);
      const notPresentAssetIds = [...allowedAssetIds.difference(existingAssetIds)];
      if (notPresentAssetIds.length === 0) {
        continue;
      }
      const album = await this.findOrFail(albumId, auth.user.id);
      results.error = undefined;
      results.success = true;

      for (const assetId of notPresentAssetIds) {
        albumAssetValues.push({ albumId, assetId });
      }
      await this.albumRepository.update(
        albumId,
        {
          id: albumId,
          updatedAt: new Date(),
          albumThumbnailAssetId: album.albumThumbnailAssetId ?? notPresentAssetIds[0],
        },
        auth.user.id,
      );
      const userIds = getUserIds(album);
      const recipientIds = userIds.filter((userId) => userId !== auth.user.id);
      events.push({ id: albumId, userIds, recipientIds });
    }

    await this.albumRepository.addAssetIdsToAlbums(albumAssetValues);
    for (const event of events) {
      this.resourceRepository.send({ userIds: event.userIds, changed: [Resource.album(event)] });
      await this.eventRepository.emit('AlbumUpdate', event);
    }

    return results;
  }

  async removeAssets(auth: AuthDto, id: string, dto: BulkIdsDto): Promise<BulkIdResponseDto[]> {
    await this.requireAccess({ auth, permission: Permission.AlbumAssetDelete, ids: [id] });

    const album = await this.findOrFail(id, auth.user.id);
    const results = await removeAssets(
      auth,
      { access: this.accessRepository, bulk: this.albumRepository },
      { parentId: id, assetIds: dto.ids, canAlwaysRemove: Permission.AlbumDelete },
    );

    const removedIds = results.filter(({ success }) => success).map(({ id }) => id);
    if (removedIds.length > 0) {
      if (album.albumThumbnailAssetId && removedIds.includes(album.albumThumbnailAssetId)) {
        await this.albumRepository.updateThumbnails();
      }

      const userIds = getUserIds(album);
      this.resourceRepository.send({ userIds, changed: [Resource.album({ id })] });
      await this.eventRepository.emit('AlbumUpdate', { id, userIds, recipientIds: [] });
    }

    return results;
  }

  async addUsers(auth: AuthDto, id: string, { albumUsers }: AddUsersDto): Promise<AlbumResponseDto> {
    await this.requireAccess({ auth, permission: Permission.AlbumShare, ids: [id] });

    const album = await this.findOrFail(id, auth.user.id);
    const addedUserIds: string[] = [];

    for (const { userId, role } of albumUsers) {
      if (role === AlbumUserRole.Owner) {
        throw new BadRequestException('Cannot add another owner');
      }

      const exists = album.albumUsers.some(({ user: { id } }) => id === userId);
      if (exists) {
        continue;
      }

      const user = await this.userRepository.get(userId, {});
      if (!user) {
        this.logger.debug('Adding user to album failed: user not found');
        throw new BadRequestException('Invalid user');
      }

      await this.albumUserRepository.create({ userId, albumId: id, role });
      addedUserIds.push(userId);
      await this.eventRepository.emit('AlbumInvite', { id, userId, senderName: auth.user.name });
    }

    if (addedUserIds.length > 0) {
      this.resourceRepository.send({
        userIds: [...getUserIds(album), ...addedUserIds],
        changed: [Resource.album({ id }), Resource.albumStatistics()],
      });
    }

    return this.mapWithMetadata(await this.findOrFail(id, auth.user.id));
  }

  async removeUser(auth: AuthDto, id: string, userId: string | 'me'): Promise<void> {
    if (userId === 'me') {
      userId = auth.user.id;
    }

    const album = await this.findOrFail(id, auth.user.id);

    const exists = album.albumUsers.find(({ user: { id } }) => id === userId);
    if (!exists) {
      throw new BadRequestException('Album not shared with user');
    }

    if (
      exists.role === AlbumUserRole.Owner &&
      album.albumUsers.filter(({ role }) => role === AlbumUserRole.Owner).length === 1
    ) {
      throw new BadRequestException('Cannot remove the last album owner');
    }

    // non-admin can remove themselves
    if (auth.user.id !== userId) {
      await this.requireAccess({ auth, permission: Permission.AlbumShare, ids: [id] });
    }

    await this.albumUserRepository.delete({ albumId: id, userId });
    this.resourceRepository.send({
      userIds: getUserIds(album),
      changed: [Resource.album({ id }), Resource.albumStatistics()],
    });
  }

  async updateUser(auth: AuthDto, id: string, userId: string, dto: UpdateAlbumUserDto): Promise<void> {
    await this.requireAccess({ auth, permission: Permission.AlbumShare, ids: [id] });

    const album = await this.findOrFail(id, userId);
    const owner = album.albumUsers[0];

    if (owner.user.id === userId) {
      throw new BadRequestException('User is owner');
    }

    await this.albumUserRepository.update({ albumId: id, userId }, { role: dto.role });
    this.resourceRepository.send({ userIds: getUserIds(album), changed: [Resource.album({ id })] });
  }

  private autoAlbumLocks = new Map<string, Promise<MapAlbumDto>>();

  private async getOwnerAutoAlbumCategories(ownerId: string): Promise<Map<string, LumenAutoAlbumCategory>> {
    const map = await this.systemMetadataRepository.get(SystemMetadataKey.LumenAutoAlbums);
    const ownerMap = map?.[ownerId];
    const categories = new Map<string, LumenAutoAlbumCategory>();
    if (!ownerMap) {
      return categories;
    }

    for (const [key, albumId] of Object.entries(ownerMap)) {
      const category = getLumenAutoAlbumCategoryFromKey(key);
      if (category && albumId) {
        categories.set(albumId, category);
      }
    }
    return categories;
  }

  private async getMappedAutoAlbumId(ownerId: string, key: string): Promise<string | undefined> {
    const map = await this.systemMetadataRepository.get(SystemMetadataKey.LumenAutoAlbums);
    return map?.[ownerId]?.[key];
  }

  private async saveMappedAutoAlbumId(ownerId: string, key: string, albumId: string): Promise<void> {
    await this.systemMetadataRepository.upsertNestedValue(SystemMetadataKey.LumenAutoAlbums, ownerId, key, albumId);
  }

  @OnEvent({ name: 'AppBootstrap', workers: [ImmichWorker.Microservices] })
  onBootstrapAutoAlbums() {
    void this.syncExistingAutoAlbums().catch((error) => {
      this.logger.warn(`Lumen auto-album bootstrap sync failed: ${error}`);
    });
  }

  @OnEvent({ name: 'LumenUploadContextUpdated' })
  async onLumenUploadContextUpdated({ assetIds }: ArgOf<'LumenUploadContextUpdated'>) {
    for (const assetId of assetIds) {
      try {
        await this.autoCategorizeAsset(assetId, true);
      } catch (error) {
        this.logger.warn(`Lumen upload context categorization failed for asset ${assetId}: ${error}`);
      }
    }
  }

  @OnEvent({ name: 'AssetMetadataExtracted', workers: [ImmichWorker.Microservices] })
  async onAssetMetadataExtractedForAutoAlbums({ assetId, source }: ArgOf<'AssetMetadataExtracted'>) {
    if (source === 'sidecar-write') {
      return;
    }

    try {
      await this.autoCategorizeAsset(assetId, true);
    } catch (error) {
      this.logger.warn(`Lumen auto-album categorization failed for asset ${assetId}: ${error}`);
    }
  }

  private async syncExistingAutoAlbums(): Promise<void> {
    const state = await this.systemMetadataRepository.get(SystemMetadataKey.LumenAutoAlbumsVersion);
    if (state?.version === LUMEN_AUTO_ALBUMS_SCHEMA_VERSION) {
      return;
    }

    const cachedAutoAlbums = (await this.systemMetadataRepository.get(SystemMetadataKey.LumenAutoAlbums)) ?? {};
    const cachedOwnedAlbums = new Map<string, MapAlbumDto[]>();
    const syncCache = {
      autoAlbums: cachedAutoAlbums,
      ownedAlbums: cachedOwnedAlbums,
    };

    const affectedUsers = new Set<string>();
    for await (const row of this.assetJobRepository.streamForMetadataExtraction(true)) {
      const ownerChanged = await this.autoCategorizeAsset(row.id, false, syncCache);
      if (ownerChanged) {
        affectedUsers.add(ownerChanged);
      }
    }

    await this.systemMetadataRepository.set(SystemMetadataKey.LumenAutoAlbumsVersion, {
      version: LUMEN_AUTO_ALBUMS_SCHEMA_VERSION,
    });

    if (affectedUsers.size === 0) {
      return;
    }

    this.resourceRepository.send({
      userIds: [...affectedUsers],
      changed: [Resource.albums(), Resource.albumStatistics(), Resource.assets(), Resource.assetStatistics()],
    });
    this.logger.log(`Lumen auto-album bootstrap sync updated assets for ${affectedUsers.size} user(s)`);
  }

  private async ensureOwnedAutoAlbum(
    ownerId: string,
    target: LumenAutoAlbumTarget,
    initialAssetId: string,
    syncCache?: {
      autoAlbums: Record<string, Record<string, string>>;
      ownedAlbums: Map<string, MapAlbumDto[]>;
    },
  ): Promise<MapAlbumDto> {
    const lockKey = `${ownerId}:${target.key}`;
    const pending = this.autoAlbumLocks.get(lockKey);
    if (pending) {
      return pending;
    }

    const task = (async () => {
      let ownedAlbums = syncCache?.ownedAlbums.get(ownerId);
      if (!ownedAlbums) {
        ownedAlbums = await this.albumRepository.getAll(ownerId, { isOwned: true });
        syncCache?.ownedAlbums.set(ownerId, ownedAlbums);
      }

      const mappedAlbumId = syncCache
        ? syncCache.autoAlbums[ownerId]?.[target.key]
        : await this.getMappedAutoAlbumId(ownerId, target.key);
      if (mappedAlbumId) {
        const byId = ownedAlbums.find((album) => album.id === mappedAlbumId);
        if (byId) {
          return byId;
        }
      }

      const normalizedTarget = target.defaultName.trim().toLowerCase();
      const existing = ownedAlbums.find((album) => album.albumName.trim().toLowerCase() === normalizedTarget);
      if (existing) {
        await this.saveMappedAutoAlbumId(ownerId, target.key, existing.id);
        if (syncCache) {
          syncCache.autoAlbums[ownerId] = { ...syncCache.autoAlbums[ownerId], [target.key]: existing.id };
        }
        return existing;
      }

      const userMetadata = await this.userRepository.getMetadata(ownerId);
      const created = await this.albumRepository.create(
        {
          albumName: target.defaultName.trim(),
          albumThumbnailAssetId: initialAssetId,
          order: getPreferences(userMetadata).albums.defaultAssetOrder,
        },
        [],
        [{ userId: ownerId, role: AlbumUserRole.Owner }],
        ownerId,
      );
      await this.saveMappedAutoAlbumId(ownerId, target.key, created.id);
      if (syncCache) {
        syncCache.autoAlbums[ownerId] = { ...syncCache.autoAlbums[ownerId], [target.key]: created.id };
        ownedAlbums.push(created);
      }
      return created;
    })();

    this.autoAlbumLocks.set(lockKey, task);
    try {
      return await task;
    } finally {
      this.autoAlbumLocks.delete(lockKey);
    }
  }

  private async autoCategorizeAsset(
    assetId: string,
    notifyRealtime: boolean,
    syncCache?: {
      autoAlbums: Record<string, Record<string, string>>;
      ownedAlbums: Map<string, MapAlbumDto[]>;
    },
  ): Promise<string | null> {
    const asset = await this.assetRepository.getById(assetId, { exifInfo: true });
    if (!asset || asset.deletedAt || asset.visibility === AssetVisibility.Locked) {
      return null;
    }

    const uploadContext = await this.assetRepository.getMetadataByKey(assetId, LUMEN_UPLOAD_CONTEXT_METADATA_KEY);
    const rawFolderName = uploadContext?.value?.folderName;
    const sourceFolderName = typeof rawFolderName === 'string' ? rawFolderName : null;

    const classification = classifyLumenAsset({
      originalFileName: asset.originalFileName,
      type: asset.type,
      make: asset.exifInfo?.make,
      model: asset.exifInfo?.model,
      locale: process.env.LUMEN_DEFAULT_LOCALE || process.env.LC_ALL || process.env.LANG,
      sourceFolderName,
    });

    if (classification.albums.length === 0) {
      return null;
    }

    const changedAlbumIds: string[] = [];
    let addedToHiddenCategory = false;
    let hasSpecificClipGameAlbum = false;

    for (const target of classification.albums) {
      if (target.key.startsWith(LUMEN_CLIP_GAME_KEY_PREFIX)) {
        hasSpecificClipGameAlbum = true;
      }
      const album = await this.ensureOwnedAutoAlbum(asset.ownerId, target, asset.id, syncCache);
      const existingIds = await this.albumRepository.getAssetIds(album.id, [asset.id]);
      if (existingIds.has(asset.id)) {
        continue;
      }

      await this.albumRepository.addAssetIds(album.id, [asset.id]);
      await this.albumRepository.update(
        album.id,
        {
          id: album.id,
          updatedAt: new Date(),
          albumThumbnailAssetId: album.albumThumbnailAssetId ?? asset.id,
        },
        asset.ownerId,
      );
      changedAlbumIds.push(album.id);
      if (target.isHiddenCategory) {
        addedToHiddenCategory = true;
      }
    }

    if (hasSpecificClipGameAlbum) {
      const genericClipsAlbumId = syncCache
        ? syncCache.autoAlbums[asset.ownerId]?.[LUMEN_CLIPS_ALBUM_KEY]
        : await this.getMappedAutoAlbumId(asset.ownerId, LUMEN_CLIPS_ALBUM_KEY);
      if (genericClipsAlbumId) {
        const inGenericClips = await this.albumRepository.getAssetIds(genericClipsAlbumId, [asset.id]);
        if (inGenericClips.has(asset.id)) {
          await this.albumRepository.removeAssetIds(genericClipsAlbumId, [asset.id]);
          changedAlbumIds.push(genericClipsAlbumId);
        }
      }
    }

    let visibilityChanged = false;
    if (classification.hideFromTimeline && addedToHiddenCategory && asset.visibility === AssetVisibility.Timeline) {
      await this.assetRepository.updateAll([asset.id], { visibility: AssetVisibility.Archive });
      visibilityChanged = true;
      if (notifyRealtime) {
        this.websocketRepository.clientSend('on_asset_hidden', asset.ownerId, asset.id);
      }
    }

    if (changedAlbumIds.length === 0 && !visibilityChanged) {
      return null;
    }

    if (notifyRealtime) {
      this.resourceRepository.send({
        userIds: [asset.ownerId],
        changed: [
          Resource.albums(),
          Resource.albumStatistics(),
          ...changedAlbumIds.map((id) => Resource.album({ id })),
          ...(visibilityChanged ? [Resource.assets(), Resource.assetStatistics()] : []),
        ],
      });
    }

    return asset.ownerId;
  }

  private findOrFail(id: string, authUserId: string) {
    return findOrFail(() => this.albumRepository.getById(id, authUserId), 'Album');
  }

  private async mapWithMetadata(album: MapAlbumDto, auth?: AuthDto): Promise<AlbumResponseDto> {
    const [metadata] = await this.albumRepository.getMetadataForIds([album.id]);
    return { ...mapAlbum(album, { auth }), ...mapAlbumMetadata(metadata) };
  }
}
