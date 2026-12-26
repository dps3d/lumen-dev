import {
  LUMEN_CLIPS_ALBUM_KEY,
  LUMEN_MEDIA_ALBUM_KEY,
  LUMEN_SCREENSHOTS_ALBUM_KEY,
  classifyLumenAsset,
  extractDeviceAlbumName,
  resolveNeutralAlbumName,
} from 'src/utils/lumen-categorizer.js';

describe('lumen-categorizer', () => {
  describe('extractDeviceAlbumName', () => {
    it('should omit redundant Apple prefix for iPhone models', () => {
      expect(extractDeviceAlbumName('Apple', 'iPhone 15 Pro')).toBe('iPhone 15 Pro');
    });

    it('should avoid duplicating make when model already starts with make', () => {
      expect(extractDeviceAlbumName('Canon', 'Canon EOS R6')).toBe('Canon EOS R6');
    });

    it('should combine make and model when distinct', () => {
      expect(extractDeviceAlbumName('Samsung', 'SM-S918B')).toBe('Samsung SM-S918B');
    });

    it('should ignore placeholder metadata values', () => {
      expect(extractDeviceAlbumName('Unknown', 'N/A')).toBeNull();
    });
  });

  describe('resolveNeutralAlbumName', () => {
    it('should resolve localized neutral names for supported locales', () => {
      expect(resolveNeutralAlbumName('clips', 'uk_UA.UTF-8')).toBe('Записи');
      expect(resolveNeutralAlbumName('screenshots', 'pl-PL')).toBe('Zrzuty ekranu');
      expect(resolveNeutralAlbumName('media', 'de_DE')).toBe('Medien');
      expect(resolveNeutralAlbumName('screenshots', 'fr')).toBe("Captures d'écran");
      expect(resolveNeutralAlbumName('clips', 'ja_JP')).toBe('録画');
    });

    it('should fall back to English for unknown or missing locales', () => {
      expect(resolveNeutralAlbumName('clips')).toBe('Recordings');
      expect(resolveNeutralAlbumName('screenshots', 'C.UTF-8')).toBe('Screenshots');
      expect(resolveNeutralAlbumName('media', 'xx')).toBe('Media');
    });
  });

  describe('classifyLumenAsset', () => {
    it('should use exact device name from EXIF metadata when present', () => {
      const result = classifyLumenAsset({
        originalFileName: 'IMG_1234.HEIC',
        type: 'IMAGE',
        make: 'Apple',
        model: 'iPhone 15 Pro',
        locale: 'uk',
      });

      expect(result).toEqual({
        category: 'device',
        albums: [{ key: 'device:iphone 15 pro', defaultName: 'iPhone 15 Pro' }],
        hideFromTimeline: false,
      });
    });

    it('should assign localized neutral default album for PC clips without device metadata', () => {
      const result = classifyLumenAsset({
        originalFileName: 'Counter-strike 2 2026.11.15 - 01.34.17.07.DVR.mp4',
        type: 'VIDEO',
        locale: 'uk',
      });

      expect(result).toEqual({
        category: 'clips',
        albums: [
          {
            key: LUMEN_CLIPS_ALBUM_KEY,
            defaultName: 'Записи',
            isHiddenCategory: true,
          },
        ],
        hideFromTimeline: true,
      });
    });

    it('should assign localized neutral default album for PC screenshots without device metadata', () => {
      const result = classifyLumenAsset({
        originalFileName: 'Screenshot 2026-12-19 195225.png',
        type: 'IMAGE',
        locale: 'en-US',
      });

      expect(result).toEqual({
        category: 'screenshots',
        albums: [
          {
            key: LUMEN_SCREENSHOTS_ALBUM_KEY,
            defaultName: 'Screenshots',
            isHiddenCategory: true,
          },
        ],
        hideFromTimeline: true,
      });
    });

    it('should assign localized neutral media album for mobile-named files without EXIF device metadata', () => {
      const result = classifyLumenAsset({
        originalFileName: 'IMG_20261219_195225.jpg',
        type: 'IMAGE',
        locale: 'de',
      });

      expect(result).toEqual({
        category: 'media',
        albums: [{ key: LUMEN_MEDIA_ALBUM_KEY, defaultName: 'Medien' }],
        hideFromTimeline: false,
      });
    });

    it('should safely skip regex evaluation on oversized adversarial filenames', () => {
      const adversarialFileName = `${'Replay 2026-12-19 19-52-25 '.repeat(1000)}.txt`;
      const startedAt = performance.now();
      const result = classifyLumenAsset({
        originalFileName: adversarialFileName,
        type: 'VIDEO',
        locale: 'uk',
      });
      const elapsedMs = performance.now() - startedAt;

      expect(result).toEqual({
        category: 'other',
        albums: [],
        hideFromTimeline: false,
      });
      expect(elapsedMs).toBeLessThan(50);
    });
  });
});
