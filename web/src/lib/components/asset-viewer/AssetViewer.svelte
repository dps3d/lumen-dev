<script lang="ts">
  import { focusTrap } from '#lib/actions/focus-trap.ts';
  import OnEvents from '#lib/components/OnEvents.svelte';
  import AssetViewerNavBar from '#lib/components/asset-viewer/AssetViewerNavBar.svelte';
  import { preloadManager } from '#lib/components/asset-viewer/PreloadManager.svelte.ts';
  import NextAssetAction from '#lib/components/asset-viewer/actions/NextAssetAction.svelte';
  import PreviousAssetAction from '#lib/components/asset-viewer/actions/PreviousAssetAction.svelte';
  import { ProjectionType } from '#lib/constants.ts';
  import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { EditToolType, editManager } from '#lib/managers/edit/edit-manager.svelte.ts';
  import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
  import {
    createActivityMutation,
    deleteActivityMutation,
    getActivityStatisticsQuery,
    getMyLikeQuery,
  } from '#lib/queries/activity.query.ts';
  import { getAssetInfoQuery, getAssetOcrQuery } from '#lib/queries/asset.query.ts';
  import { createQuery, executeMutation, queryClient } from '#lib/queries/client.ts';
  import { getFacesQuery } from '#lib/queries/face.query.ts';
  import { QueryKeys } from '#lib/queries/query-keys.ts';
  import { getStackQuery } from '#lib/queries/stack.query.ts';
  import { getAssetActions } from '#lib/services/asset.service.ts';
  import { lumenUiStore } from '#lib/stores/lumen-ui.svelte.ts';
  import { mediaQueryManager } from '#lib/stores/media-query-manager.svelte.ts';
  import { ocrManager } from '#lib/stores/ocr.svelte.ts';
  import { alwaysLoadOriginalVideo } from '#lib/stores/preferences.store.ts';
  import { SlideshowNavigation, SlideshowState, slideshowStore } from '#lib/stores/slideshow.store.ts';
  import { getAssetMediaUrl, getSharedLink, handlePromiseError } from '#lib/utils.ts';
  import { navigateToAsset } from '#lib/utils/asset-utils.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { InvocationTracker } from '#lib/utils/invocationTracker.ts';
  import { navigate } from '#lib/utils/navigation.ts';
  import { SlideshowHistory } from '#lib/utils/slideshow-history.ts';
  import { toTimelineAsset } from '#lib/utils/timeline-util.ts';
  import {
    AssetMediaSize,
    AssetTypeEnum,
    ReactionType,
    type AlbumResponseDto,
    type AssetResponseDto,
    type PersonResponseDto,
    type StackResponseDto,
  } from '@immich/sdk';
  import { CommandPaletteDefaultProvider, shortcuts } from '@immich/ui';
  import { type MutationMeta } from '@tanstack/svelte-query';
  import { onDestroy, onMount } from 'svelte';
  import type { SwipeCustomEvent } from 'svelte-gestures';
  import { t } from 'svelte-i18n';
  import { fly } from 'svelte/transition';
  import { browser } from '$app/env';
  import Thumbnail from '../assets/thumbnail/Thumbnail.svelte';
  import ActivityStatus from './ActivityStatus.svelte';
  import ActivityViewer from './ActivityViewer.svelte';
  import DetailPanel from './DetailPanel.svelte';
  import ImagePanoramaViewer from './ImagePanoramaViewer.svelte';
  import OcrButton from './OcrButton.svelte';
  import PhotoViewer from './PhotoViewer.svelte';
  import SlideshowBar from './SlideshowBar.svelte';
  import SlideshowMetadataOverlay from './SlideshowMetadataOverlay.svelte';
  import VideoWrapperViewer from './VideoWrapperViewer.svelte';
  import EditorPanel from './editor/EditorPanel.svelte';
  import CropArea from './editor/transform-tool/CropArea.svelte';

  export type AssetCursor = {
    current: AssetResponseDto;
    nextAsset?: AssetResponseDto;
    previousAsset?: AssetResponseDto;
  };

  interface Props {
    cursor: AssetCursor;
    showNavigation?: boolean;
    withStacked?: boolean;
    isShared?: boolean;
    album?: AlbumResponseDto;
    person?: PersonResponseDto;
    onAssetChange?: (asset: AssetResponseDto) => void;
    onClose?: (assetId: string) => void;
    onRandom?: () => Promise<{ id: string } | undefined>;
  }

  let {
    cursor,
    showNavigation = true,
    withStacked = false,
    isShared = false,
    album,
    person,
    onAssetChange,
    onClose,
    onRandom,
  }: Props = $props();

  const {
    restartProgress: restartSlideshowProgress,
    stopProgress: stopSlideshowProgress,
    slideshowNavigation,
    slideshowState,
    slideshowRepeat,
    slideshowAutoplay,
  } = slideshowStore;
  const stackThumbnailSize = 60;
  const stackSelectedThumbnailSize = 65;

  let previewStackedAsset: AssetResponseDto | undefined = $state();

  const asset = $derived(previewStackedAsset ?? cursor.current);
  let deletedStackId = $state<string>();
  const currentStackId = $derived(withStacked && !authManager.isSharedLink ? cursor.current.stack?.id : undefined);
  const stackId = $derived(currentStackId === deletedStackId ? undefined : currentStackId);
  const activityParams = $derived({ albumId: album?.id ?? '', assetId: asset.id });
  const isActivityEnabled = $derived(!!album && isShared && authManager.authenticated);
  let sharedLink = getSharedLink();
  const queries = {
    stack: createQuery(() => ({ ...getStackQuery(stackId ?? ''), enabled: !!stackId })),
    activityStatistics: createQuery(() => ({
      ...getActivityStatisticsQuery(activityParams),
      enabled: isActivityEnabled,
    })),
    myLike: createQuery(() => ({ ...getMyLikeQuery(activityParams), enabled: isActivityEnabled })),
    ocr: createQuery(() => ({ ...getAssetOcrQuery(asset.id), enabled: !sharedLink })),
    faces: createQuery(() => ({ ...getFacesQuery(asset.id), enabled: !sharedLink })),
  };
  const stack = $derived(
    queries.stack.data?.assets.some(({ id }) => id === cursor.current.id) ? queries.stack.data : undefined,
  );
  const commentCount = $derived(queries.activityStatistics.data?.comments ?? 0);
  const likeCount = $derived(queries.activityStatistics.data?.likes ?? 0);
  const myLike = $derived(queries.myLike.data ?? null);
  const ocrData = $derived(queries.ocr.data ?? []);
  const assetFaces = $derived(queries.faces.data ?? []);
  const nextAsset = $derived(cursor.nextAsset);
  const previousAsset = $derived(cursor.previousAsset);
  let fullscreenElement = $state<Element>();

  let isPlayingOriginalVideo = $state($alwaysLoadOriginalVideo);
  let slideshowStartAssetId = $state<string>();

  const setPlayOriginalVideo = (value: boolean) => {
    isPlayingOriginalVideo = value;
  };

  const handleFavorite = async () => {
    if (!album || !album.isActivityEnabled) {
      return;
    }

    const meta: MutationMeta = { error: { toast: 'errors.unable_to_change_favorite' } };
    await (myLike
      ? executeMutation(() => deleteActivityMutation(meta), [{ id: myLike.id }])
      : executeMutation(
          () => createActivityMutation(meta),
          [{ activityCreateDto: { ...activityParams, type: ReactionType.Like } }],
        ));
  };

  const onAssetUpdate = (updatedAsset: AssetResponseDto) => {
    if (asset.id !== updatedAsset.id) {
      return;
    }

    cursor = { ...cursor, current: updatedAsset };
    if (assetViewerManager.asset?.id === updatedAsset.id) {
      assetViewerManager.setAsset(updatedAsset);
    }
  };

  const onAssetsRestore = (assetIds: string[]) => {
    if (assetIds.includes(asset.id)) {
      onAssetUpdate({ ...asset, isTrashed: false });
    }
  };

  const onAssetsUndoArchive = async (assets: TimelineAsset[]) => {
    if (assets.length === 0) {
      return;
    }
    const restoredAsset = assets[0];
    await assetViewerManager.setAssetId(restoredAsset.id);
    await navigate({ targetRoute: 'current', assetId: restoredAsset.id });
  };

  const onStackDelete = ({ id }: { id: string }) => {
    deletedStackId = id;
    closeViewer();
  };

  const onStackUpdate = ({ id, assets }: StackResponseDto) => {
    if (stackId === id && assets.every((stackedAsset) => stackedAsset.id !== cursor.current.id)) {
      showStackedAsset(assets[0]);
    }
  };

  const showStackedAsset = (stackedAsset: AssetResponseDto) => {
    cursor = { ...cursor, current: { ...stackedAsset, stack: cursor.current.stack } };
  };

  const onPersonThumbnailReady = ({ id: personId }: { id: string }) => {
    if (person && person.id !== personId) {
      return;
    }

    return queryClient.invalidateQueries({ queryKey: QueryKeys.faces({ id: asset.id }) });
  };

  let isExpandedToFullscreen = $state(false);
  let isClosing = $state(false);
  let isAnimating = $state(false);
  let backdropElement = $state<HTMLElement>();
  let viewerSurfaceElement = $state<HTMLElement>();
  let backdropPointerDown = false;
  let activeAnimations: Animation[] = [];
  let dragPointerId: number | null = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragStartTime = 0;
  let dragLocked: 'none' | 'vertical' | 'horizontal' = 'none';
  let dragOffsetY = $state(0);

  const isMobile = $derived(mediaQueryManager.maxMd);
  const isSlideshow = $derived($slideshowState !== SlideshowState.None);
  const canUsePopup = $derived(lumenUiStore.isStudio && lumenUiStore.popupViewerEnabled && !isSlideshow);
  const isPopupDesktop = $derived(canUsePopup && !isMobile && !isExpandedToFullscreen);
  const isPopupMobile = $derived(canUsePopup && isMobile && !isExpandedToFullscreen);
  const isLightboxMode = $derived(isPopupDesktop || isPopupMobile);
  const dragScale = $derived(dragOffsetY > 0 ? Math.max(0.86, 1 - dragOffsetY / 1200) : 1);
  const dragSurfaceTransform = $derived(
    dragOffsetY > 0 ? `translate3d(0, ${dragOffsetY}px, 0) scale(${dragScale})` : undefined,
  );
  const dragBackdropOpacity = $derived(dragOffsetY > 0 ? Math.max(0.15, 1 - dragOffsetY / 420) : undefined);

  const cancelAnimations = () => {
    for (const animation of activeAnimations) {
      animation.cancel();
    }
    activeAnimations = [];
    isAnimating = false;
  };

  const findVisibleThumbnailRect = (assetId: string): DOMRect | null => {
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

  const computeFlipTransform = (
    originRect: { left: number; top: number; width: number; height: number },
    targetRect: DOMRect,
  ) => {
    const dx = originRect.left + originRect.width / 2 - (targetRect.left + targetRect.width / 2);
    const dy = originRect.top + originRect.height / 2 - (targetRect.top + targetRect.height / 2);
    const ratio = Math.min(
      originRect.width / Math.max(targetRect.width, 1),
      originRect.height / Math.max(targetRect.height, 1),
    );
    const scale = Math.min(Math.max(ratio, 0.2), 0.88);
    return `translate3d(${dx}px, ${dy}px, 0) scale(${scale})`;
  };

  const runOpenAnimation = () => {
    if (!isLightboxMode || mediaQueryManager.reducedMotion || !viewerSurfaceElement) {
      return;
    }

    cancelAnimations();
    isAnimating = true;

    const originRect = assetViewerManager.consumeOriginRect(asset.id) ?? findVisibleThumbnailRect(asset.id);
    const targetRect = viewerSurfaceElement.getBoundingClientRect();

    const surfaceAnimation =
      originRect && targetRect.width > 0 && targetRect.height > 0
        ? viewerSurfaceElement.animate(
            [
              {
                transform: computeFlipTransform(originRect, targetRect),
                opacity: 0.45,
              },
              {
                transform: 'translate3d(0, 0, 0) scale(1)',
                opacity: 1,
              },
            ],
            { duration: 260, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
          )
        : viewerSurfaceElement.animate(
            [
              { transform: 'scale(0.95)', opacity: 0 },
              { transform: 'scale(1)', opacity: 1 },
            ],
            { duration: 200, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
          );

    const openAnimations: Animation[] = [surfaceAnimation];

    if (backdropElement) {
      openAnimations.push(
        backdropElement.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 190, easing: 'ease-out' }),
      );
    }

    activeAnimations = openAnimations;

    void Promise.allSettled(openAnimations.map((animation) => animation.finished)).then(() => {
      if (activeAnimations === openAnimations) {
        activeAnimations = [];
        isAnimating = false;
      }
    });
  };

  const requestClose = async (targetAssetId: string) => {
    if (isClosing || !onClose) {
      return;
    }

    if (!isLightboxMode || mediaQueryManager.reducedMotion || !viewerSurfaceElement) {
      onClose(targetAssetId);
      return;
    }

    isClosing = true;
    cancelAnimations();
    isAnimating = true;

    const startOffsetY = dragOffsetY;
    const startTransform = dragSurfaceTransform ?? 'translate3d(0, 0, 0) scale(1)';
    const startBackdropOpacity = dragBackdropOpacity ?? 1;
    const destRect =
      findVisibleThumbnailRect(asset.id) ??
      (stack?.primaryAssetId ? findVisibleThumbnailRect(stack.primaryAssetId) : null);
    const surfaceRect = viewerSurfaceElement.getBoundingClientRect();
    const baseWidth = viewerSurfaceElement.offsetWidth;
    const baseHeight = viewerSurfaceElement.offsetHeight;
    const baseCenterX = surfaceRect.left + surfaceRect.width / 2;
    const baseCenterY = surfaceRect.top + surfaceRect.height / 2 - startOffsetY;
    const baseRect = new DOMRect(baseCenterX - baseWidth / 2, baseCenterY - baseHeight / 2, baseWidth, baseHeight);

    dragOffsetY = 0;

    const surfaceAnimation =
      destRect && baseRect.width > 0 && baseRect.height > 0
        ? viewerSurfaceElement.animate(
            [
              { transform: startTransform, opacity: 1 },
              {
                transform: computeFlipTransform(destRect, baseRect),
                opacity: 0,
              },
            ],
            { duration: 200, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' },
          )
        : viewerSurfaceElement.animate(
            [
              { transform: startTransform, opacity: 1 },
              {
                transform: startOffsetY > 0 ? `translate3d(0, ${startOffsetY + 120}px, 0) scale(0.92)` : 'scale(0.95)',
                opacity: 0,
              },
            ],
            { duration: 170, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' },
          );

    const closeAnimations: Animation[] = [surfaceAnimation];

    if (backdropElement) {
      closeAnimations.push(
        backdropElement.animate([{ opacity: startBackdropOpacity }, { opacity: 0 }], {
          duration: 180,
          easing: 'ease-in',
          fill: 'forwards',
        }),
      );
    }

    activeAnimations = closeAnimations;

    await Promise.allSettled(closeAnimations.map((animation) => animation.finished));
    isAnimating = false;
    onClose(targetAssetId);
  };

  const resetDragState = () => {
    dragPointerId = null;
    dragLocked = 'none';
  };

  const handleSurfacePointerDown = (event: PointerEvent) => {
    if (
      !isPopupMobile ||
      isClosing ||
      !event.isPrimary ||
      event.pointerType === 'mouse' ||
      assetViewerManager.zoom > 1 ||
      ocrManager.showOverlay ||
      assetViewerManager.isFaceEditMode ||
      assetViewerManager.isShowEditor ||
      showDetailPanel ||
      assetViewerManager.isShowActivityPanel
    ) {
      return;
    }

    const target = event.target;
    if (target instanceof Element) {
      if (
        target.closest(
          'button, input, select, textarea, a, [role="slider"], [role="button"], [data-overlay-interactive]',
        )
      ) {
        return;
      }
      if (target instanceof HTMLVideoElement) {
        const rect = target.getBoundingClientRect();
        if (event.clientY > rect.bottom - 80) {
          return;
        }
      }
    }

    dragPointerId = event.pointerId;
    dragStartX = event.clientX;
    dragStartY = event.clientY;
    dragStartTime = performance.now();
    dragLocked = 'none';
  };

  const handleSurfacePointerMove = (event: PointerEvent) => {
    if (dragPointerId !== event.pointerId || isClosing) {
      return;
    }

    const dx = event.clientX - dragStartX;
    const dy = event.clientY - dragStartY;

    if (dragLocked === 'none') {
      if (Math.abs(dy) <= 12 && Math.abs(dx) <= 12) {
        return;
      }
      dragLocked = dy > 12 && dy > Math.abs(dx) * 1.4 ? 'vertical' : 'horizontal';
    }

    if (dragLocked === 'vertical') {
      dragOffsetY = Math.max(0, dy);
    }
  };

  const handleSurfacePointerEnd = (event: PointerEvent) => {
    if (dragPointerId !== event.pointerId) {
      return;
    }

    const wasVertical = dragLocked === 'vertical';
    const currentOffsetY = dragOffsetY;
    const elapsed = Math.max(performance.now() - dragStartTime, 1);
    const velocity = currentOffsetY / elapsed;
    resetDragState();

    if (!wasVertical || currentOffsetY <= 0) {
      return;
    }

    if (currentOffsetY > 95 || velocity > 0.55) {
      void requestClose(stack?.primaryAssetId ?? asset.id);
      return;
    }

    const startTransform = dragSurfaceTransform ?? 'translate3d(0, 0, 0) scale(1, 1)';
    const startBackdropOpacity = dragBackdropOpacity ?? 1;
    dragOffsetY = 0;

    if (!mediaQueryManager.reducedMotion && viewerSurfaceElement) {
      activeAnimations.push(
        viewerSurfaceElement.animate(
          [{ transform: startTransform }, { transform: 'translate3d(0, 0, 0) scale(1, 1)' }],
          { duration: 180, easing: 'cubic-bezier(0.2, 0.9, 0.2, 1)' },
        ),
      );
      if (backdropElement) {
        activeAnimations.push(
          backdropElement.animate([{ opacity: startBackdropOpacity }, { opacity: 1 }], {
            duration: 180,
            easing: 'ease-out',
          }),
        );
      }
    }
  };

  const handleBackdropPointerDown = (event: PointerEvent) => {
    backdropPointerDown = event.target === event.currentTarget && event.button === 0;
  };

  const handleBackdropClick = (event: MouseEvent) => {
    const shouldClose = backdropPointerDown && event.target === event.currentTarget && !isClosing;
    backdropPointerDown = false;
    if (shouldClose) {
      void requestClose(stack?.primaryAssetId ?? asset.id);
    }
  };

  const handleTogglePopupExpand = () => {
    cancelAnimations();
    isExpandedToFullscreen = !isExpandedToFullscreen;
  };

  onMount(() => {
    runOpenAnimation();
    const slideshowStateUnsubscribe = slideshowState.subscribe((value) => {
      if (value === SlideshowState.PlaySlideshow) {
        slideshowHistory.reset();
        slideshowHistory.queue(toTimelineAsset(asset));
        handlePromiseError(handlePlaySlideshow());
      } else if (value === SlideshowState.StopSlideshow) {
        handlePromiseError(handleStopSlideshow());
      }
    });

    const slideshowNavigationUnsubscribe = slideshowNavigation.subscribe((value) => {
      if (value !== SlideshowNavigation.Shuffle) {
        return;
      }

      slideshowHistory.reset();
      slideshowHistory.queue(toTimelineAsset(asset));
    });

    return () => {
      slideshowStateUnsubscribe();
      slideshowNavigationUnsubscribe();
    };
  });

  onDestroy(() => {
    cancelAnimations();
    assetViewerManager.resetPanelState();
    syncAssetViewerOpenClass(false);
    preloadManager.destroy();
  });

  const closeViewer = () => {
    void requestClose(asset.id);
  };

  const closeEditor = async () => {
    if (editManager.hasAppliedEdits) {
      const refreshedAsset = await queryClient.query(getAssetInfoQuery({ id: asset.id }));
      onAssetChange?.(refreshedAsset);
      assetViewerManager.setAsset(refreshedAsset);
    }
    assetViewerManager.closeEditor();
  };

  const tracker = new InvocationTracker();
  const navigateAsset = (order?: 'previous' | 'next') => {
    if (!order) {
      if ($slideshowState === SlideshowState.PlaySlideshow) {
        order = $slideshowNavigation === SlideshowNavigation.AscendingOrder ? 'previous' : 'next';
      } else {
        return;
      }
    }

    preloadManager.cancelBeforeNavigation(order);

    if (tracker.isActive()) {
      return;
    }

    void tracker.invoke(async () => {
      const isShuffle =
        $slideshowState === SlideshowState.PlaySlideshow && $slideshowNavigation === SlideshowNavigation.Shuffle;

      let hasNext: boolean;

      if (isShuffle) {
        hasNext = order === 'previous' ? slideshowHistory.previous() : slideshowHistory.next();
        if (!hasNext) {
          const asset = await onRandom?.();
          if (asset) {
            slideshowHistory.queue(asset);
            hasNext = true;
          }
        }
      } else {
        hasNext =
          order === 'previous' ? await navigateToAsset(cursor.previousAsset) : await navigateToAsset(cursor.nextAsset);
      }

      if ($slideshowState !== SlideshowState.PlaySlideshow) {
        return;
      }

      if (hasNext) {
        $restartSlideshowProgress = true;
        return;
      }

      if ($slideshowRepeat && slideshowStartAssetId) {
        await assetViewerManager.setAssetId(slideshowStartAssetId);
        $restartSlideshowProgress = true;
        return;
      }

      await handleStopSlideshow();
    }, $t('error_while_navigating'));
  };

  const navigateStack = (direction: 'previous' | 'next') => {
    if (!stack || !withStacked || assetViewerManager.isShowEditor) {
      return;
    }
    const currentIndex = stack.assets.findIndex(({ id }) => id === asset.id);
    if (currentIndex === -1) {
      return;
    }
    const nextIndex = direction === 'previous' ? currentIndex - 1 : currentIndex + 1;
    if (nextIndex < 0 || nextIndex >= stack.assets.length) {
      return;
    }
    showStackedAsset(stack.assets[nextIndex]);
  };

  /** Slide show mode */

  let assetViewerHtmlElement = $state<HTMLElement>();

  const slideshowHistory = new SlideshowHistory((asset) => {
    handlePromiseError(assetViewerManager.setAssetId(asset.id).then(() => ($restartSlideshowProgress = true)));
  });

  const handleVideoStarted = () => {
    if ($slideshowState === SlideshowState.PlaySlideshow) {
      $stopSlideshowProgress = true;
    }
  };

  const handlePlaySlideshow = async () => {
    slideshowStartAssetId = asset.id;
    if (!$slideshowAutoplay) {
      $slideshowState = SlideshowState.PauseSlideshow;
    }
    try {
      await assetViewerHtmlElement?.requestFullscreen?.();
    } catch (error) {
      handleError(error, $t('errors.unable_to_enter_fullscreen'));
      $slideshowState = SlideshowState.StopSlideshow;
    }
  };

  const handleStopSlideshow = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch (error) {
      handleError(error, $t('errors.unable_to_exit_fullscreen'));
    } finally {
      $stopSlideshowProgress = true;
      $slideshowState = SlideshowState.None;
    }
  };

  const handleStackedAssetMouseEvent = (isMouseOver: boolean, stackedAsset: AssetResponseDto) => {
    previewStackedAsset = isMouseOver ? stackedAsset : undefined;
  };

  let isFullScreen = $derived(!!fullscreenElement);

  $effect(() => {
    if (album && !album.isActivityEnabled && commentCount === 0) {
      assetViewerManager.closeActivityPanel();
    }
  });

  const syncAssetViewerOpenClass = (isOpen: boolean) => {
    if (browser) {
      document.body.classList.toggle('asset-viewer-open', isOpen);
    }
  };

  $effect(() => {
    syncAssetViewerOpenClass(!isLightboxMode);
  });

  $effect(() => {
    void asset;
    ocrManager.clear();
  });

  let lastCursor = $state<AssetCursor>();

  $effect(() => {
    if (cursor.current.id === lastCursor?.current.id) {
      return;
    }
    if (lastCursor) {
      preloadManager.updateAfterNavigation(lastCursor, cursor, sharedLink);
    }
    if (!lastCursor) {
      preloadManager.initializePreloads(cursor, sharedLink);
    }
    lastCursor = cursor;
  });

  const viewerKind = $derived.by(() => {
    if (previewStackedAsset) {
      return previewStackedAsset.type === AssetTypeEnum.Image ? 'PhotoViewer' : 'StackVideoViewer';
    }
    if (asset.type === AssetTypeEnum.Video) {
      return 'VideoViewer';
    }
    if (assetViewerManager.isPlayingMotionPhoto && asset.livePhotoVideoId) {
      return 'LiveVideoViewer';
    }

    if (
      asset.exifInfo?.projectionType === ProjectionType.EQUIRECTANGULAR ||
      (asset.originalPath && asset.originalPath.toLowerCase().endsWith('.insp'))
    ) {
      return 'ImagePanaramaViewer';
    }
    if (assetViewerManager.isShowEditor && editManager.selectedTool?.type === EditToolType.Transform) {
      return 'CropArea';
    }
    return 'PhotoViewer';
  });

  const showActivityStatus = $derived(
    $slideshowState === SlideshowState.None &&
      isShared &&
      ((album && album.isActivityEnabled) || commentCount > 0) &&
      !queries.activityStatistics.isLoading,
  );
  const showOcrButton = $derived(
    $slideshowState === SlideshowState.None &&
      asset.type === AssetTypeEnum.Image &&
      !assetViewerManager.isShowEditor &&
      ocrData.length > 0,
  );
  const { Tag, TagPeople } = $derived(getAssetActions($t, asset));
  const showDetailPanel = $derived(
    asset.hasMetadata &&
      $slideshowState === SlideshowState.None &&
      assetViewerManager.isShowDetailPanel &&
      !assetViewerManager.isShowEditor,
  );
  const showPreviousAction = $derived(
    $slideshowState === SlideshowState.None &&
      showNavigation &&
      !assetViewerManager.isShowEditor &&
      !assetViewerManager.isFaceEditMode &&
      !!previousAsset,
  );
  const showNextAction = $derived(
    $slideshowState === SlideshowState.None &&
      showNavigation &&
      !assetViewerManager.isShowEditor &&
      !assetViewerManager.isFaceEditMode &&
      !!nextAsset,
  );

  const onSwipe = (event: SwipeCustomEvent) => {
    if (assetViewerManager.zoom > 1 || dragOffsetY > 0) {
      return;
    }

    if (ocrManager.showOverlay) {
      return;
    }

    if (event.detail.direction === 'left') {
      navigateAsset('next');
    } else if (event.detail.direction === 'right') {
      navigateAsset('previous');
    }
  };
</script>

<CommandPaletteDefaultProvider name={$t('assets')} actions={[Tag, TagPeople]} />
<OnEvents
  {onAssetUpdate}
  {onAssetsRestore}
  {onAssetsUndoArchive}
  {onStackDelete}
  {onStackUpdate}
  {onPersonThumbnailReady}
/>

<svelte:document
  bind:fullscreenElement
  {@attach shortcuts([
    { shortcut: { key: 'ArrowUp' }, onShortcut: () => navigateStack('previous') },
    { shortcut: { key: 'ArrowDown' }, onShortcut: () => navigateStack('next') },
  ])}
></svelte:document>

<section
  id="immich-asset-viewer"
  class={['fixed inset-0 z-40 overflow-hidden', isLightboxMode ? 'flex items-center justify-center' : 'bg-black']}
  {@attach focusTrap()}
  bind:this={assetViewerHtmlElement}
>
  {#if isLightboxMode}
    <div
      bind:this={backdropElement}
      data-testid="lightbox-backdrop"
      aria-hidden="true"
      class="fixed inset-0 transform-[translateZ(0)] bg-black/72 backdrop-blur-[6px] will-change-[opacity]"
      style:opacity={dragBackdropOpacity}
      onpointerdown={handleBackdropPointerDown}
      onpointercancel={() => (backdropPointerDown = false)}
      onclick={handleBackdropClick}
    ></div>
  {/if}

  {#if isPopupDesktop && showPreviousAction}
    <div
      class={[
        'fixed inset-s-2 top-1/2 z-20 -translate-y-1/2 transition-opacity duration-150 sm:inset-s-3',
        isClosing && 'pointer-events-none opacity-0',
      ]}
    >
      <PreviousAssetAction outer onPreviousAsset={() => navigateAsset('previous')} />
    </div>
  {/if}

  <div
    bind:this={viewerSurfaceElement}
    data-testid="viewer-surface"
    role="presentation"
    class={[
      'relative z-10 grid grid-cols-4 overflow-hidden',
      isPopupDesktop
        ? 'h-[90dvh] w-[min(90vw,calc(100vw-136px))] grid-rows-[56px_1fr] rounded-2xl border border-white/12 bg-neutral-950 shadow-[0_24px_80px_rgba(0,0,0,0.72)]'
        : isPopupMobile
          ? 'h-[96dvh] w-[96vw] grid-rows-[56px_1fr] rounded-2xl border border-white/10 bg-neutral-950 shadow-[0_16px_48px_rgba(0,0,0,0.7)]'
          : 'size-full grid-rows-[64px_1fr] bg-black',
    ]}
    style:transform={dragSurfaceTransform}
    style:will-change={isAnimating || dragOffsetY > 0 ? 'transform, opacity' : undefined}
    onpointerdown={handleSurfacePointerDown}
    onpointermove={handleSurfacePointerMove}
    onpointerup={handleSurfacePointerEnd}
    onpointercancel={handleSurfacePointerEnd}
  >
    {#if $slideshowState === SlideshowState.None && !assetViewerManager.isShowEditor}
      <div class="col-span-4 col-start-1 row-span-1 row-start-1 transition-transform">
        <AssetViewerNavBar
          {asset}
          {album}
          {person}
          {stack}
          onClose={onClose ? () => void requestClose(stack?.primaryAssetId ?? asset.id) : undefined}
          {isPlayingOriginalVideo}
          {setPlayOriginalVideo}
          compact={isLightboxMode}
          showPopupToggle={canUsePopup && !isMobile}
          isPopupExpanded={isExpandedToFullscreen}
          onTogglePopupExpand={handleTogglePopupExpand}
        />
      </div>
    {/if}

    {#if $slideshowState !== SlideshowState.None}
      <div class="absolute inset-s-0 top-0 flex w-full justify-start">
        <SlideshowBar
          {isFullScreen}
          assetType={previewStackedAsset?.type ?? asset.type}
          onSetToFullScreen={() => assetViewerHtmlElement?.requestFullscreen?.()}
          onPrevious={() => navigateAsset('previous')}
          onNext={() => navigateAsset('next')}
          onClose={() => ($slideshowState = SlideshowState.StopSlideshow)}
        />
      </div>
    {/if}

    {#if !isPopupDesktop && showPreviousAction}
      <div class="col-span-1 col-start-1 row-span-full row-start-1 my-auto justify-self-start">
        <PreviousAssetAction onPreviousAsset={() => navigateAsset('previous')} />
      </div>
    {/if}

    {#if lumenUiStore.isCinema}
      <div aria-hidden="true" class="pointer-events-none absolute inset-0 z-[-2] overflow-hidden">
        <img
          src={getAssetMediaUrl({ id: asset.id, size: AssetMediaSize.Thumbnail, cacheKey: asset.thumbhash })}
          alt=""
          class="size-full scale-125 object-cover opacity-42 blur-3xl saturate-150 transition-all duration-700"
        />
      </div>
    {/if}
    <div data-testid="viewer-content" class="relative z-[-1] col-span-4 col-start-1 row-span-full row-start-1">
      {#if viewerKind === 'StackVideoViewer'}
        <VideoWrapperViewer
          asset={previewStackedAsset!}
          cacheKey={previewStackedAsset!.thumbhash}
          projectionType={previewStackedAsset!.exifInfo?.projectionType}
          loopVideo={true}
          onPreviousAsset={() => navigateAsset('previous')}
          onNextAsset={() => navigateAsset('next')}
          onClose={closeViewer}
          onVideoEnded={() => navigateAsset()}
          onVideoStarted={handleVideoStarted}
          playOriginalVideo={isPlayingOriginalVideo}
        />
      {:else if viewerKind === 'LiveVideoViewer'}
        <VideoWrapperViewer
          {asset}
          assetId={asset.livePhotoVideoId!}
          cacheKey={asset.thumbhash}
          projectionType={asset.exifInfo?.projectionType}
          loopVideo={$slideshowState !== SlideshowState.PlaySlideshow}
          onPreviousAsset={() => navigateAsset('previous')}
          onNextAsset={() => navigateAsset('next')}
          onVideoEnded={() => (assetViewerManager.isPlayingMotionPhoto = false)}
          playOriginalVideo={isPlayingOriginalVideo}
        />
      {:else if viewerKind === 'ImagePanaramaViewer'}
        <ImagePanoramaViewer {asset} {ocrData} />
      {:else if viewerKind === 'CropArea'}
        <CropArea {asset} />
      {:else if viewerKind === 'PhotoViewer'}
        <PhotoViewer cursor={{ ...cursor, current: asset }} {sharedLink} {ocrData} {assetFaces} {onSwipe} />
      {:else if viewerKind === 'VideoViewer'}
        <VideoWrapperViewer
          {asset}
          cacheKey={asset.thumbhash}
          projectionType={asset.exifInfo?.projectionType}
          loopVideo={$slideshowState !== SlideshowState.PlaySlideshow}
          extendedControls
          onPreviousAsset={() => navigateAsset('previous')}
          onNextAsset={() => navigateAsset('next')}
          onClose={closeViewer}
          onVideoEnded={() => navigateAsset()}
          onVideoStarted={handleVideoStarted}
          playOriginalVideo={isPlayingOriginalVideo}
        />
      {/if}

      {#if showActivityStatus}
        <div class="absolute inset-e-0 bottom-0 me-8 mb-20">
          <ActivityStatus
            disabled={!album?.isActivityEnabled}
            isLiked={myLike}
            numberOfComments={commentCount}
            numberOfLikes={likeCount}
            onFavorite={handleFavorite}
          />
        </div>
      {/if}

      {#if showOcrButton}
        <div class="absolute inset-e-0 bottom-0 me-6 mb-6 drop-shadow-[0_0_1px_rgba(0,0,0,0.4)]">
          <OcrButton />
        </div>
      {/if}

      {#if $slideshowState !== SlideshowState.None}
        <SlideshowMetadataOverlay {asset} />
      {/if}
    </div>

    {#if !isPopupDesktop && showNextAction}
      <div class="col-span-1 col-start-4 row-span-full row-start-1 my-auto justify-self-end">
        <NextAssetAction onNextAsset={() => navigateAsset('next')} />
      </div>
    {/if}

    {#if showDetailPanel || assetViewerManager.isShowEditor}
      <div
        transition:fly={{ duration: 150 }}
        data-testid="detail-panel"
        class={[
          'row-span-4 row-start-1 overflow-y-auto bg-light transition-all dark:border-l dark:border-s-immich-dark-gray',
          showDetailPanel ? (isPopupDesktop ? 'w-80 lg:w-90' : 'w-90') : 'w-100',
        ]}
        translate="yes"
      >
        {#if showDetailPanel}
          <DetailPanel {asset} {assetFaces} currentAlbum={album} />
        {:else if assetViewerManager.isShowEditor}
          <EditorPanel {asset} onClose={closeEditor} />
        {/if}
      </div>
    {/if}

    {#if stack && withStacked && !assetViewerManager.isShowEditor && $slideshowState === SlideshowState.None}
      <div data-testid="stack-slideshow" class="absolute bottom-0 col-span-4 col-start-1 w-fit max-w-full">
        <div class="no-wrap horizontal-scrollbar relative flex flex-row overflow-x-auto overflow-y-hidden">
          {#each stack.assets as stackedAsset (stackedAsset.id)}
            <div
              class={['relative inline-block px-1 pb-2 transition-all']}
              style:bottom={stackedAsset.id === asset.id ? '0' : '-10px'}
            >
              <Thumbnail
                imageClass={stackedAsset.id === asset.id ? 'border-2 border-white' : 'brightness-70'}
                brokenAssetClass="text-xs"
                asset={toTimelineAsset(stackedAsset)}
                onClick={() => {
                  showStackedAsset(stackedAsset);
                  previewStackedAsset = undefined;
                }}
                onMouseEvent={({ isMouseOver }) => handleStackedAssetMouseEvent(isMouseOver, stackedAsset)}
                readonly
                thumbnailSize={stackedAsset.id === asset.id ? stackSelectedThumbnailSize : stackThumbnailSize}
                showStackedIcon={false}
                disableLinkMouseOver
              />

              {#if stackedAsset.id === asset.id}
                <div class="flex w-full place-content-center place-items-center">
                  <div class="mt-0.5 flex size-2 rounded-full bg-white"></div>
                </div>
              {/if}
            </div>
          {/each}
        </div>
      </div>
    {/if}

    {#if isShared && album && assetViewerManager.isShowActivityPanel && authManager.authenticated}
      <div
        transition:fly={{ duration: 150 }}
        id="activity-panel"
        class="row-span-5 row-start-1 w-90 overflow-y-auto transition-all md:w-115 dark:border-l dark:border-s-immich-dark-gray"
        translate="yes"
      >
        <ActivityViewer
          disabled={!album.isActivityEnabled}
          assetType={asset.type}
          albumUsers={album.albumUsers}
          albumId={album.id}
          assetId={asset.id}
        />
      </div>
    {/if}
  </div>

  {#if isPopupDesktop && showNextAction}
    <div
      class={[
        'fixed inset-e-2 top-1/2 z-20 -translate-y-1/2 transition-opacity duration-150 sm:inset-e-3',
        isClosing && 'pointer-events-none opacity-0',
      ]}
    >
      <NextAssetAction outer onNextAsset={() => navigateAsset('next')} />
    </div>
  {/if}
</section>

<style>
  #immich-asset-viewer {
    contain: layout;
  }

  [data-testid='viewer-surface'] {
    contain: layout paint style;
  }

  .horizontal-scrollbar::-webkit-scrollbar {
    width: 8px;
    height: 10px;
  }

  /* Track */
  .horizontal-scrollbar::-webkit-scrollbar-track {
    background: #000000;
    border-radius: 16px;
  }

  /* Handle */
  .horizontal-scrollbar::-webkit-scrollbar-thumb {
    background: rgba(159, 159, 159, 0.408);
    border-radius: 16px;
  }

  /* Handle on hover */
  .horizontal-scrollbar::-webkit-scrollbar-thumb:hover {
    background: #adcbfa;
    border-radius: 16px;
  }
</style>
