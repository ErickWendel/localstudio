import { useCallback, useEffect, useRef, useState } from 'react';
import type Konva from 'konva';
import { Image as KonvaImage } from 'react-konva';
import type { CommonElementProps } from './canvas-element-props';

// A broken image (its src failed to load: missing, revoked or corrupt file) makes
// CanvasRenderingContext2D.drawImage throw. Konva draws synchronously when the stage
// resizes, inside React's commit, so a single broken GIF would unmount the whole editor.
function isBrokenImage(media: HTMLImageElement | HTMLVideoElement) {
  return media instanceof HTMLImageElement && media.complete && media.naturalWidth === 0;
}

function useIsBrokenImage(media: HTMLImageElement | HTMLVideoElement) {
  const [broken, setBroken] = useState(() => isBrokenImage(media));

  useEffect(() => {
    const update = () => setBroken(isBrokenImage(media));
    update();
    if (!(media instanceof HTMLImageElement)) return;
    media.addEventListener('load', update);
    media.addEventListener('error', update);
    return () => {
      media.removeEventListener('load', update);
      media.removeEventListener('error', update);
    };
  }, [media]);

  return broken;
}

export function CanvasMediaNode({
  commonProps,
  media,
  nodeRef,
  redrawContinuously,
}: {
  commonProps: CommonElementProps;
  media: HTMLImageElement | HTMLVideoElement;
  nodeRef: (node: Konva.Node | null) => void;
  redrawContinuously: boolean;
}) {
  const imageRef = useRef<Konva.Image>(null);
  const broken = useIsBrokenImage(media);
  const setImageRef = useCallback(
    (node: Konva.Image | null) => {
      imageRef.current = node;
      nodeRef(node);
    },
    [nodeRef],
  );

  useEffect(() => {
    let animationFrameId: number | undefined;
    const redraw = () => imageRef.current?.getLayer()?.batchDraw();
    const redrawFrame = () => {
      redraw();
      animationFrameId = window.requestAnimationFrame(redrawFrame);
    };
    const startRedraw = () => {
      if (animationFrameId !== undefined) return;
      animationFrameId = window.requestAnimationFrame(redrawFrame);
    };
    const stopRedraw = () => {
      if (animationFrameId === undefined) return;
      window.cancelAnimationFrame(animationFrameId);
      animationFrameId = undefined;
    };

    redraw();
    if (media instanceof HTMLVideoElement) {
      media.addEventListener('loadeddata', redraw);
      media.addEventListener('seeked', redraw);
      media.addEventListener('timeupdate', redraw);
      media.addEventListener('play', startRedraw);
      media.addEventListener('pause', stopRedraw);
      media.addEventListener('ended', stopRedraw);
      if (!media.paused) startRedraw();
    } else if (redrawContinuously && !broken) {
      startRedraw();
    }

    return () => {
      stopRedraw();
      if (!(media instanceof HTMLVideoElement)) return;
      media.removeEventListener('loadeddata', redraw);
      media.removeEventListener('seeked', redraw);
      media.removeEventListener('timeupdate', redraw);
      media.removeEventListener('play', startRedraw);
      media.removeEventListener('pause', stopRedraw);
      media.removeEventListener('ended', stopRedraw);
    };
  }, [broken, media, redrawContinuously]);

  // Without an image Konva draws nothing but keeps the node's size, so the element can
  // still be selected, moved or deleted.
  return <KonvaImage {...commonProps} image={broken ? undefined : media} ref={setImageRef} />;
}
