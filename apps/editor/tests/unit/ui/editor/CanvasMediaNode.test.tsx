import { act, render } from '@testing-library/react';
import type Konva from 'konva';
import { Layer, Stage } from 'react-konva';
import { vi } from 'vitest';
import type { CommonElementProps } from '../../../../src/ui/editor/canvas/canvas-element-props';
import { CanvasMediaNode } from '../../../../src/ui/editor/canvas/CanvasMediaNode';

const noop = () => undefined;
const commonProps: CommonElementProps = {
  draggable: true,
  height: 64,
  offsetX: 0,
  offsetY: 0,
  opacity: 1,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  skewX: 0,
  skewY: 0,
  width: 64,
  x: 0,
  y: 0,
  onClick: noop,
  onContextMenu: noop,
  onDblClick: noop,
  onDblTap: noop,
  onDragEnd: noop,
  onDragMove: noop,
  onMouseEnter: noop,
  onMouseLeave: noop,
  onMouseMove: noop,
  onTap: noop,
  onTransform: noop,
  onTransformEnd: noop,
};

function createImage({ complete, naturalWidth }: { complete: boolean; naturalWidth: number }) {
  const image = document.createElement('img');
  const state = { complete, naturalWidth };
  Object.defineProperty(image, 'complete', { configurable: true, get: () => state.complete });
  Object.defineProperty(image, 'naturalWidth', {
    configurable: true,
    get: () => state.naturalWidth,
  });
  return { image, state };
}

function renderMediaNode(media: HTMLImageElement, redrawContinuously = true) {
  let node: Konva.Image | null = null;
  const nodeRef = (value: Konva.Node | null) => {
    node = value as Konva.Image | null;
  };
  const view = render(
    <Stage width={200} height={200}>
      <Layer>
        <CanvasMediaNode
          commonProps={commonProps}
          media={media}
          nodeRef={nodeRef}
          redrawContinuously={redrawContinuously}
        />
      </Layer>
    </Stage>,
  );
  return { ...view, getNode: () => node };
}

describe('CanvasMediaNode', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('draws a loaded GIF', () => {
    const { image } = createImage({ complete: true, naturalWidth: 64 });
    const { getNode } = renderMediaNode(image);

    expect(getNode()?.image()).toBe(image);
  });

  it('keeps a broken GIF out of Konva so drawing it cannot throw', () => {
    const { image } = createImage({ complete: true, naturalWidth: 0 });
    const requestAnimationFrame = vi.spyOn(window, 'requestAnimationFrame');
    const { getNode } = renderMediaNode(image);

    const node = getNode();
    expect(node?.image()).toBeUndefined();
    // The element keeps its size, so it can still be selected and moved.
    expect(node?.width()).toBe(64);
    expect(node?.height()).toBe(64);
    // No continuous redraw loop for an image that can never be drawn.
    expect(requestAnimationFrame).not.toHaveBeenCalled();
  });

  it('stops drawing a GIF when its source fails and draws it again once it loads', () => {
    const { image, state } = createImage({ complete: false, naturalWidth: 0 });
    const { getNode } = renderMediaNode(image, false);
    expect(getNode()?.image()).toBe(image);

    state.complete = true;
    act(() => {
      image.dispatchEvent(new Event('error'));
    });
    expect(getNode()?.image()).toBeUndefined();

    state.naturalWidth = 64;
    act(() => {
      image.dispatchEvent(new Event('load'));
    });
    expect(getNode()?.image()).toBe(image);
  });
});
