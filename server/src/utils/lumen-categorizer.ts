export interface LumenAssetClassificationInput {
  originalFileName: string;
  type: string;
  make?: string | null;
  model?: string | null;
}

export interface LumenAssetClassification {
  category: 'pc' | 'phone' | 'other';
  albums: string[];
  hideFromTimeline: boolean;
}

export const LUMEN_PC_ALBUM_NAME = 'ПК';
export const LUMEN_PC_SCREENSHOTS_ALBUM_NAME = 'Скріни ПК';
export const LUMEN_PHONE_ALBUM_NAME = 'Телефон';

const MOBILE_EXIF_REGEX =
  /\b(?:apple|iphone|ipad|ipod|replaykit|xiaomi|redmi|poco|samsung|google|pixel|oneplus|huawei|honor|oppo|vivo|realme|motorola|moto|nothing|xperia)\b|(?:^|\b)(?:sm-[a-z]\d+|asus_)/i;

const MOBILE_PREFIX_IGNORE_REGEX =
  /^(?:img|vid|pxl|mvimg|dsc|mov|dcim|rpreplay|screenrecording|screen_recording|screenshot|svid|inshot|vn\d)\b/i;

// 1) NVIDIA ShadowPlay / NVIDIA App: "Counter-strike 2 2026.11.15 - 01.34.17.07.DVR.mp4" or without ".DVR"
const NVIDIA_CLIP_REGEX =
  /^(.+?)\s+\d{4}\.\d{2}\.\d{2}\s+-\s+\d{2}\.\d{2}\.\d{2}(?:\.\d+)*(?:\.DVR)?\.[A-Za-z0-9]+$/i;

// 2) Generic *.DVR.<ext> replay clip
const GENERIC_DVR_REGEX = /^(.+?)(?:\s+\d{4}[._-]\d{2}[._-]\d{2}.*)?\.DVR\.[A-Za-z0-9]+$/i;

// 3) AMD Adrenalin ReLive: "Game Name_2026.12.19-17.15.mp4" or "Game Name_replay_2026.12.19-17.15.mp4"
const AMD_RELIVE_REGEX = /^(.+?)_(?:replay_)?\d{4}\.\d{2}\.\d{2}-\d{2}\.\d{2}(?:[._-]\d+)*\.[A-Za-z0-9]+$/i;

// 4) OBS Replay Buffer: "Replay 2026-12-19 17-15-00.mp4"
const OBS_REPLAY_REGEX = /^Replay[\s_-]+\d{4}[-.]\d{2}[-.]\d{2}[\s_-]+\d{2}[-.]\d{2}[-.]\d{2}.*\.(?:mp4|mkv|webm|mov|avi)$/i;

// 5) Windows Game Bar / Medal / Steam video: "Game Name 2026-12-19 17-15-00.mp4"
const GAMEBAR_CLIP_REGEX = /^(.+?)\s+\d{4}-\d{2}-\d{2}\s+\d{2}-\d{2}-\d{2}(?:[\s_-]\d+)*\.(?:mp4|mkv|webm|avi)$/i;

// 6) PC Screenshots (Windows Snipping Tool, Win+PrtSc, Ukrainian/Russian Windows, Steam, Lightshot, ShareX/Flameshot)
const PC_SCREENSHOT_REGEXES = [
  // Windows 11 Snipping Tool (EN/UK/RU): "Screenshot 2026-12-19 195225.png", "Знімок екрана 2026-12-19 195225.png", "Снимок экрана 2026-12-19 195225.png"
  /^(?:Screenshot|Знімок екрана|Знімок екрану|Снимок экрана)\s+\d{4}[-.]\d{2}[-.]\d{2}\s+\d{6}(?:\s*\(\d+\))?\.(?:png|jpe?g|webp|bmp)$/i,
  // Windows Win+PrtSc (EN/UK/RU): "Screenshot (12).png", "Знімок екрана (12).png", "Снимок экрана (12).png"
  /^(?:Screenshot|Знімок екрана|Знімок екрану|Снимок экрана)\s*\(\d+\)\.(?:png|jpe?g|webp|bmp)$/i,
  // Steam screenshots: "20261219195225_1.jpg"
  /^\d{14}_\d+\.(?:jpe?g|png|webp)$/i,
  // Lightshot: "Screenshot_1.png" .. "Screenshot_9999.png"
  /^Screenshot_\d{1,4}\.(?:png|jpe?g|webp)$/i,
  // ShareX / Flameshot / OBS screenshot: "2026-12-19_19-52-25.png" or "2026-12-19 19-52-25.png"
  /^\d{4}-\d{2}-\d{2}[\s_]\d{2}-\d{2}-\d{2}(?:[\s_-]\d+)?\.(?:png|jpe?g|webp)$/i,
];

const MOBILE_FILENAME_REGEXES = [
  /^(?:IMG|VID|PXL|MVIMG|DSC|MOV|DCIM|RPReplay|ScreenRecording|Screen_Recording|Screenshot|SVID|InShot|VN\d)[\s_-]?\d/i,
  /^[A-Z]\d{3}_\d{8}_[A-Z]\d{3}\.[A-Za-z0-9]+$/i, // Blackmagic Camera iOS (e.g. A001_07071203_C027.mov)
  /^\d{8}_\d{6}(?:_\d+)?\.(?:jpg|jpeg|heic|heif|png|mp4|mov|3gp|dng)$/i, // Android / Samsung YYYYMMDD_HHMMSS
  /\.(?:heic|heif)$/i,
];

const normalizeGameName = (raw: string): string | null => {
  const cleaned = raw.replaceAll(/[_]+/g, ' ').replaceAll(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length > 100) {
    return null;
  }
  return cleaned;
};

const buildPcResult = (rawGameName: string | null): LumenAssetClassification => {
  const gameName = rawGameName ? normalizeGameName(rawGameName) : null;
  const albums =
    gameName && gameName.toLowerCase() !== LUMEN_PC_ALBUM_NAME.toLowerCase()
      ? [LUMEN_PC_ALBUM_NAME, gameName]
      : [LUMEN_PC_ALBUM_NAME];

  return {
    category: 'pc',
    albums,
    hideFromTimeline: true,
  };
};

export const classifyLumenAsset = ({
  originalFileName,
  type,
  make,
  model,
}: LumenAssetClassificationInput): LumenAssetClassification => {
  const fileName = originalFileName.trim();
  const exifText = `${make ?? ''} ${model ?? ''}`.trim();
  const hasMobileExif = exifText.length > 0 && MOBILE_EXIF_REGEX.test(exifText);

  if (!hasMobileExif) {
    const nvidiaMatch = NVIDIA_CLIP_REGEX.exec(fileName);
    if (nvidiaMatch) {
      return buildPcResult(nvidiaMatch[1]);
    }

    const dvrMatch = GENERIC_DVR_REGEX.exec(fileName);
    if (dvrMatch) {
      return buildPcResult(dvrMatch[1]);
    }

    const amdMatch = AMD_RELIVE_REGEX.exec(fileName);
    if (amdMatch && !MOBILE_PREFIX_IGNORE_REGEX.test(amdMatch[1].trim())) {
      return buildPcResult(amdMatch[1]);
    }

    if (OBS_REPLAY_REGEX.test(fileName)) {
      return buildPcResult(null);
    }

    if (type.toUpperCase() === 'VIDEO') {
      const gamebarMatch = GAMEBAR_CLIP_REGEX.exec(fileName);
      if (gamebarMatch && !MOBILE_PREFIX_IGNORE_REGEX.test(gamebarMatch[1].trim())) {
        return buildPcResult(gamebarMatch[1]);
      }
    }

    if (type.toUpperCase() === 'IMAGE' && PC_SCREENSHOT_REGEXES.some((re) => re.test(fileName))) {
      return {
        category: 'pc',
        albums: [LUMEN_PC_ALBUM_NAME, LUMEN_PC_SCREENSHOTS_ALBUM_NAME],
        hideFromTimeline: true,
      };
    }
  }

  if (hasMobileExif || MOBILE_FILENAME_REGEXES.some((re) => re.test(fileName))) {
    return {
      category: 'phone',
      albums: [LUMEN_PHONE_ALBUM_NAME],
      hideFromTimeline: false,
    };
  }

  return {
    category: 'other',
    albums: [],
    hideFromTimeline: false,
  };
};
