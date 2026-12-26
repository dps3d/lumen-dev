export type LumenNeutralAlbumKey = 'clips' | 'screenshots' | 'media';

export interface LumenAssetClassificationInput {
  originalFileName: string;
  type: string;
  make?: string | null;
  model?: string | null;
  locale?: string | null;
}

export interface LumenAutoAlbumTarget {
  key: string;
  defaultName: string;
  isHiddenCategory?: boolean;
}

export interface LumenAssetClassification {
  category: 'clips' | 'screenshots' | 'device' | 'media' | 'other';
  albums: LumenAutoAlbumTarget[];
  hideFromTimeline: boolean;
}

export const LUMEN_CLIPS_ALBUM_KEY: LumenNeutralAlbumKey = 'clips';
export const LUMEN_SCREENSHOTS_ALBUM_KEY: LumenNeutralAlbumKey = 'screenshots';
export const LUMEN_MEDIA_ALBUM_KEY: LumenNeutralAlbumKey = 'media';

export const LUMEN_NEUTRAL_ALBUM_NAMES: Record<string, Record<LumenNeutralAlbumKey, string>> = {
  en: { clips: 'Recordings', screenshots: 'Screenshots', media: 'Media' },
  uk: { clips: 'Записи', screenshots: 'Скріншоти', media: 'Медіа' },
  pl: { clips: 'Nagrania', screenshots: 'Zrzuty ekranu', media: 'Media' },
  de: { clips: 'Aufnahmen', screenshots: 'Screenshots', media: 'Medien' },
  fr: { clips: 'Enregistrements', screenshots: "Captures d'écran", media: 'Médias' },
  es: { clips: 'Grabaciones', screenshots: 'Capturas de pantalla', media: 'Multimedia' },
  it: { clips: 'Registrazioni', screenshots: 'Screenshot', media: 'Media' },
  pt: { clips: 'Gravações', screenshots: 'Capturas de tela', media: 'Mídia' },
  nl: { clips: 'Opnames', screenshots: 'Schermafbeeldingen', media: 'Media' },
  cs: { clips: 'Nahrávky', screenshots: 'Snímky obrazovky', media: 'Média' },
  sk: { clips: 'Nahrávky', screenshots: 'Snímky obrazovky', media: 'Médiá' },
  ro: { clips: 'Înregistrări', screenshots: 'Capturi de ecran', media: 'Media' },
  tr: { clips: 'Kayıtlar', screenshots: 'Ekran Görüntüleri', media: 'Medya' },
  ja: { clips: '録画', screenshots: 'スクリーンショット', media: 'メディア' },
  ko: { clips: '녹화', screenshots: '스크린샷', media: '미디어' },
  zh: { clips: '录制', screenshots: '截图', media: '媒体' },
};

const IGNORED_DEVICE_VALUES = new Set(['unknown', 'none', 'n/a', 'null', 'undefined', '-']);

const MOBILE_PREFIX_IGNORE_REGEX =
  /^(?:img|vid|pxl|mvimg|dsc|mov|dcim|rpreplay|screenrecording|screen_recording|screenshot|svid|inshot|vn\d)\b/i;

const MAX_CLASSIFIABLE_FILENAME_LENGTH = 512;

const NVIDIA_CLIP_REGEX =
  /^(.+?)\s+\d{4}\.\d{2}\.\d{2}\s+-\s+\d{2}\.\d{2}\.\d{2}(?:\.\d+)*(?:\.DVR)?\.[A-Za-z0-9]+$/i;

const GENERIC_DVR_REGEX = /^.+\.DVR\.[A-Za-z0-9]{1,16}$/i;

const AMD_RELIVE_REGEX = /^(.+?)_(?:replay_)?\d{4}\.\d{2}\.\d{2}-\d{2}\.\d{2}(?:[._-]\d+)*\.[A-Za-z0-9]+$/i;

const OBS_REPLAY_REGEX = /^Replay[\s_-]+\d{4}[-.]\d{2}[-.]\d{2}[\s_-]+\d{2}[-.]\d{2}[-.]\d{2}.*\.(?:mp4|mkv|webm|mov|avi)$/i;

const GAMEBAR_CLIP_REGEX = /^(.+?)\s+\d{4}-\d{2}-\d{2}\s+\d{2}-\d{2}-\d{2}(?:[\s_-]\d+)*\.(?:mp4|mkv|webm|avi)$/i;

const PC_SCREENSHOT_REGEXES = [
  /^(?:Screenshot|Знімок екрана|Знімок екрану|Снимок экрана)\s+\d{4}[-.]\d{2}[-.]\d{2}\s+\d{6}(?:\s*\(\d+\))?\.(?:png|jpe?g|webp|bmp)$/i,
  /^(?:Screenshot|Знімок екрана|Знімок екрану|Снимок экрана)\s*\(\d+\)\.(?:png|jpe?g|webp|bmp)$/i,
  /^\d{14}_\d+\.(?:jpe?g|png|webp)$/i,
  /^Screenshot_\d{1,4}\.(?:png|jpe?g|webp)$/i,
  /^\d{4}-\d{2}-\d{2}[\s_]\d{2}-\d{2}-\d{2}(?:[\s_-]\d+)?\.(?:png|jpe?g|webp)$/i,
];

const MOBILE_FILENAME_REGEXES = [
  /^(?:IMG|VID|PXL|MVIMG|DSC|MOV|DCIM|RPReplay|ScreenRecording|Screen_Recording|Screenshot|SVID|InShot|VN\d)[\s_-]?\d/i,
  /^[A-Z]\d{3}_\d{8}_[A-Z]\d{3}\.[A-Za-z0-9]+$/i,
  /^\d{8}_\d{6}(?:_\d+)?\.(?:jpg|jpeg|heic|heif|png|mp4|mov|3gp|dng)$/i,
  /\.(?:heic|heif)$/i,
];

const normalizeLocaleCode = (locale?: string | null): string => {
  if (!locale) {
    return 'en';
  }
  const primary = locale.trim().toLowerCase().split(/[-_.@]/, 1)[0];
  return primary && primary in LUMEN_NEUTRAL_ALBUM_NAMES ? primary : 'en';
};

export const resolveNeutralAlbumName = (key: LumenNeutralAlbumKey, locale?: string | null): string => {
  const lang = normalizeLocaleCode(locale);
  return LUMEN_NEUTRAL_ALBUM_NAMES[lang][key];
};

const cleanMetadataValue = (value?: string | null): string | null => {
  if (!value) {
    return null;
  }
  const normalized = value.replaceAll(/\s+/g, ' ').trim();
  if (!normalized || IGNORED_DEVICE_VALUES.has(normalized.toLowerCase())) {
    return null;
  }
  return normalized;
};

export const extractDeviceAlbumName = (make?: string | null, model?: string | null): string | null => {
  const cleanMake = cleanMetadataValue(make);
  const cleanModel = cleanMetadataValue(model);

  if (!cleanMake && !cleanModel) {
    return null;
  }

  let combined: string;
  if (cleanMake && cleanModel) {
    const modelLower = cleanModel.toLowerCase();
    const makeLower = cleanMake.toLowerCase();
    if (
      modelLower.startsWith(makeLower) ||
      (makeLower === 'apple' && /^(?:iphone|ipad|ipod)\b/i.test(cleanModel))
    ) {
      combined = cleanModel;
    } else {
      combined = `${cleanMake} ${cleanModel}`;
    }
  } else {
    combined = (cleanModel ?? cleanMake)!;
  }

  return combined.slice(0, 100).trim() || null;
};

export const classifyLumenAsset = ({
  originalFileName,
  type,
  make,
  model,
  locale,
}: LumenAssetClassificationInput): LumenAssetClassification => {
  const fileName = originalFileName.trim();
  const deviceName = extractDeviceAlbumName(make, model);

  if (deviceName) {
    return {
      category: 'device',
      albums: [
        {
          key: `device:${deviceName.toLowerCase()}`,
          defaultName: deviceName,
        },
      ],
      hideFromTimeline: false,
    };
  }

  if (!fileName || fileName.length > MAX_CLASSIFIABLE_FILENAME_LENGTH) {
    return {
      category: 'other',
      albums: [],
      hideFromTimeline: false,
    };
  }

  const isClip =
    NVIDIA_CLIP_REGEX.test(fileName) ||
    GENERIC_DVR_REGEX.test(fileName) ||
    (() => {
      const amdMatch = AMD_RELIVE_REGEX.exec(fileName);
      return Boolean(amdMatch && !MOBILE_PREFIX_IGNORE_REGEX.test(amdMatch[1].trim()));
    })() ||
    OBS_REPLAY_REGEX.test(fileName) ||
    (type.toUpperCase() === 'VIDEO' &&
      (() => {
        const gamebarMatch = GAMEBAR_CLIP_REGEX.exec(fileName);
        return Boolean(gamebarMatch && !MOBILE_PREFIX_IGNORE_REGEX.test(gamebarMatch[1].trim()));
      })());

  if (isClip) {
    return {
      category: 'clips',
      albums: [
        {
          key: LUMEN_CLIPS_ALBUM_KEY,
          defaultName: resolveNeutralAlbumName(LUMEN_CLIPS_ALBUM_KEY, locale),
          isHiddenCategory: true,
        },
      ],
      hideFromTimeline: true,
    };
  }

  if (type.toUpperCase() === 'IMAGE' && PC_SCREENSHOT_REGEXES.some((re) => re.test(fileName))) {
    return {
      category: 'screenshots',
      albums: [
        {
          key: LUMEN_SCREENSHOTS_ALBUM_KEY,
          defaultName: resolveNeutralAlbumName(LUMEN_SCREENSHOTS_ALBUM_KEY, locale),
          isHiddenCategory: true,
        },
      ],
      hideFromTimeline: true,
    };
  }

  if (MOBILE_FILENAME_REGEXES.some((re) => re.test(fileName))) {
    return {
      category: 'media',
      albums: [
        {
          key: LUMEN_MEDIA_ALBUM_KEY,
          defaultName: resolveNeutralAlbumName(LUMEN_MEDIA_ALBUM_KEY, locale),
        },
      ],
      hideFromTimeline: false,
    };
  }

  return {
    category: 'other',
    albums: [],
    hideFromTimeline: false,
  };
};
