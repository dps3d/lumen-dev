export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const findVisibleThumbnailRect = (assetId: string): DOMRect | null => {
  const candidates = document.querySelectorAll<HTMLElement>(
    `[data-thumbnail-focus-container][data-asset="${CSS.escape(assetId)}"]`,
  );
  for (const candidate of candidates) {
    if (candidate.closest('#immich-asset-viewer')) {
      continue;
    }
    const rect = candidate.getBoundingClientRect();
    if (
      rect.width > 0 &&
      rect.height > 0 &&
      rect.bottom > 0 &&
      rect.top < window.innerHeight &&
      rect.right > 0 &&
      rect.left < window.innerWidth
    ) {
      return rect;
    }
  }
  return null;
};

export const computeFlipTransform = (originRect: RectLike, targetRect: RectLike): string => {
  const dx = originRect.left + originRect.width / 2 - (targetRect.left + targetRect.width / 2);
  const dy = originRect.top + originRect.height / 2 - (targetRect.top + targetRect.height / 2);
  const ratio = Math.min(
    originRect.width / Math.max(targetRect.width, 1),
    originRect.height / Math.max(targetRect.height, 1),
  );
  const scale = Math.min(Math.max(ratio, 0.2), 0.88);
  return `translate3d(${dx}px, ${dy}px, 0) scale(${scale})`;
};

export const computeUnscaledSurfaceRect = (surface: HTMLElement, dragOffsetY: number): DOMRect => {
  const surfaceRect = surface.getBoundingClientRect();
  const baseWidth = surface.offsetWidth;
  const baseHeight = surface.offsetHeight;
  const baseCenterX = surfaceRect.left + surfaceRect.width / 2;
  const baseCenterY = surfaceRect.top + surfaceRect.height / 2 - dragOffsetY;
  return new DOMRect(baseCenterX - baseWidth / 2, baseCenterY - baseHeight / 2, baseWidth, baseHeight);
};
