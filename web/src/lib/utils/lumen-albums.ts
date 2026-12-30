import { LumenCategory, type AlbumResponseDto } from '@immich/sdk';

export const isPcClipAlbum = (album: Pick<AlbumResponseDto, 'lumenCategory'>): boolean =>
  album.lumenCategory === LumenCategory.Clips || album.lumenCategory === LumenCategory.ClipGame;
