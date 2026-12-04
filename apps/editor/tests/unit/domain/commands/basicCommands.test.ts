import { basicCommands } from '../../../../src/domain/commands/elements/basicCommands';
import { sampleProject } from '../../../../src/domain/projects/sampleProject';
import type { ProjectDocument, ShapeElement } from '../../../../src/domain/documents/model';

function createShapeFixture(overrides: Partial<ShapeElement> = {}) {
  const project = sampleProject.createSampleProject();
  const shape: ShapeElement = {
    id: 'shape-test',
    type: 'shape',
    shape: 'rect',
    x: 120,
    y: 160,
    width: 240,
    height: 180,
    rotation: 0,
    locked: false,
    visible: true,
    opacity: 1,
    fill: '#37FD76',
    stroke: '#FFFFFF',
    strokeWidth: 4,
    ...overrides,
  };
  return {
    ...project,
    elements: {
      ...project.elements,
      [shape.id]: shape,
    },
    pages: project.pages.map((page) =>
      page.id === 'page-1' ? { ...page, elementIds: [...page.elementIds, shape.id] } : page,
    ),
  };
}

function createTemplateFixture(): ProjectDocument {
  return {
    ...sampleProject.createSampleProject(),
    slideLayouts: {
      'layout-title': {
        id: 'layout-title',
        name: 'Title',
        background: { type: 'color', color: '#101010' },
        elementIds: ['layout-title-text', 'layout-body-text'],
        elements: {
          'layout-title-text': {
            id: 'layout-title-text',
            type: 'text',
            text: 'Template title',
            x: 96,
            y: 96,
            width: 640,
            height: 120,
            rotation: 0,
            locked: false,
            visible: true,
            opacity: 1,
            fontFamily: 'Inter',
            fontSize: 52,
            fontWeight: 700,
            fill: '#FFFFFF',
            align: 'left',
            placeholderRole: 'title',
            templateSource: { layoutId: 'layout-title', type: 'layout' },
          },
          'layout-body-text': {
            id: 'layout-body-text',
            type: 'text',
            text: 'Template body',
            x: 128,
            y: 300,
            width: 980,
            height: 180,
            rotation: 0,
            locked: false,
            visible: true,
            opacity: 0.86,
            fontFamily: 'Open Sans',
            fontSize: 34,
            fontWeight: 500,
            fill: '#CFE6D6',
            align: 'center',
            lineHeight: 1.2,
            verticalAlign: 'middle',
            placeholderRole: 'body',
            templateSource: { layoutId: 'layout-title', type: 'layout' },
          },
        },
        placeholderRoles: ['title', 'body'],
        placeholderVisibility: {
          body: true,
          footer: true,
          slideNumber: true,
          title: true,
        },
      },
    },
    themes: {
      'theme-studio': {
        id: 'theme-studio',
        name: 'Studio',
        palette: {
          accent: '#37FD76',
          background: '#050D10',
          mutedText: '#91999D',
          surface: '#0C1417',
          text: '#FFFFFF',
        },
        typography: {
          bodyFontFamily: 'Inter',
          headingFontFamily: 'Orbitron',
        },
      },
    },
  };
}

describe('editor commands', () => {
  it('aligns an element to page horizontal center immutably', () => {
    const project = sampleProject.createSampleProject();
    const command = new basicCommands.AlignElementCommand(
      'page-1',
      'image-hero',
      'horizontal-center',
    );
    const next = command.execute(project);

    expect(next).not.toBe(project);
    expect(next.elements['image-hero']?.x).toBe((1920 - 980) / 2);
    expect(project.elements['image-hero']?.x).toBe(55);
  });

  it('aligns an element to centered page edges', () => {
    const project = sampleProject.createSampleProject();
    const left = new basicCommands.AlignElementCommand(
      'page-1',
      'image-hero',
      'page-left-center',
    ).execute(project);
    const bottom = new basicCommands.AlignElementCommand(
      'page-1',
      'image-hero',
      'page-bottom-center',
    ).execute(project);

    expect(left.elements['image-hero']?.x).toBe(0);
    expect(left.elements['image-hero']?.y).toBe((1080 - 735) / 2);
    expect(bottom.elements['image-hero']?.x).toBe((1920 - 980) / 2);
    expect(bottom.elements['image-hero']?.y).toBe(1080 - 735);
  });

  it('centers text glyphs on the page instead of leaving them on the left of the frame', () => {
    const project = sampleProject.createSampleProject();
    const title = project.elements['text-title'];
    if (!title || title.type !== 'text') throw new Error('Expected sample title text');
    const leftAligned = {
      ...project,
      elements: {
        ...project.elements,
        'text-title': {
          ...title,
          align: 'left' as const,
          paragraphs: [
            {
              align: 'left' as const,
              fill: title.fill,
              fontFamily: title.fontFamily,
              fontSize: title.fontSize,
              fontStyle: 'normal' as const,
              fontWeight: title.fontWeight,
              indent: 0,
              lineHeight: 1,
              marginLeft: 0,
              spaceAfter: 0,
              spaceBefore: 0,
              text: title.text,
            },
          ],
          verticalAlign: 'top' as const,
          x: 40,
          y: 80,
        },
      },
    };
    const centered = new basicCommands.AlignElementCommand(
      'page-1',
      'text-title',
      'page-center',
    ).execute(leftAligned);
    const text = centered.elements['text-title'];

    expect(text).toMatchObject({
      align: 'center',
      verticalAlign: 'middle',
      x: (1920 - title.width) / 2,
      y: (1080 - title.height) / 2,
    });
    expect(text?.type === 'text' ? text.paragraphs?.[0]?.align : undefined).toBe('center');
    expect(leftAligned.elements['text-title']).toMatchObject({ align: 'left', x: 40 });
  });

  it('brings an element to front by moving its id to the end', () => {
    const project = sampleProject.createSampleProject();
    const command = new basicCommands.SetZOrderCommand('page-1', 'image-hero', 'front');
    const next = command.execute(project);

    expect(next.pages[0]?.elementIds.at(-1)).toBe('image-hero');
  });

  it('duplicates an element as the topmost unlocked copy', () => {
    const project = sampleProject.createSampleProject();
    const command = new basicCommands.DuplicateElementCommand(
      'page-1',
      'text-title',
      'text-title-copy',
    );
    const next = command.execute(project);

    expect(next).not.toBe(project);
    expect(next.elements['text-title-copy']).toMatchObject({
      id: 'text-title-copy',
      type: 'text',
      text: 'AI Design Revolution',
      x: 1184,
      y: 464,
      locked: false,
    });
    expect(next.pages[0]?.elementIds.at(-1)).toBe('text-title-copy');
    expect(project.elements['text-title-copy']).toBeUndefined();
  });

  it('deletes an element and removes it from z-order', () => {
    const project = new basicCommands.SetElementAnimationBuildsCommand(
      'page-1',
      ['text-subtitle'],
      (elementId) => `build-${elementId}`,
      { effect: 'reveal', trigger: 'on-click', delayMs: 0 },
    ).execute(sampleProject.createSampleProject());
    const command = new basicCommands.DeleteElementCommand('page-1', 'text-subtitle');
    const next = command.execute(project);

    expect(next.elements['text-subtitle']).toBeUndefined();
    expect(next.pages[0]?.elementIds).not.toContain('text-subtitle');
    expect(next.pages[0]?.animationBuilds).toEqual([]);
  });

  it('deletes an image element while keeping its asset in the project library', () => {
    const project = sampleProject.createSampleProject();
    const command = new basicCommands.DeleteElementCommand('page-1', 'image-hero');
    const next = command.execute(project);

    expect(next.elements['image-hero']).toBeUndefined();
    expect(next.assets['asset-hero']).toBeDefined();
    expect(next.pages[0]?.elementIds).not.toContain('image-hero');
  });

  it('replaces an image asset while preserving its frame and z-order', () => {
    const project = sampleProject.createSampleProject();
    const command = new basicCommands.ReplaceImageAssetCommand('image-hero', {
      id: 'asset-generated-replacement',
      type: 'image',
      name: 'replacement.png',
      mimeType: 'image/png',
      objectUrl: 'blob:replacement',
    });
    const next = command.execute(project);

    expect(next).not.toBe(project);
    expect(next.elements['image-hero']).toMatchObject({
      id: 'image-hero',
      type: 'image',
      assetId: 'asset-generated-replacement',
      x: 55,
      y: 200,
      width: 980,
      height: 735,
      rotation: 0,
    });
    expect(next.pages[0]?.elementIds).toEqual(project.pages[0]?.elementIds);
    expect(next.assets['asset-generated-replacement']).toBeDefined();
    expect(next.assets['asset-hero']).toBeDefined();
    expect(project.elements['image-hero']).toMatchObject({ type: 'image', assetId: 'asset-hero' });
  });

  it('replaces an element with media while preserving its id and z-order', () => {
    const project = sampleProject.createSampleProject();
    const command = new basicCommands.ReplaceElementWithMediaCommand('image-hero', {
      asset: {
        id: 'asset-gif-replacement',
        type: 'gif',
        name: 'replacement.gif',
        mimeType: 'image/gif',
        objectUrl: 'blob:replacement-gif',
      },
      element: {
        id: 'image-hero',
        type: 'gif',
        assetId: 'asset-gif-replacement',
        x: 120,
        y: 220,
        width: 640,
        height: 360,
        rotation: 0,
        locked: false,
        visible: true,
        opacity: 1,
        playing: true,
      },
    });
    const next = command.execute(project);

    expect(next).not.toBe(project);
    expect(next.elements['image-hero']).toMatchObject({
      id: 'image-hero',
      type: 'gif',
      assetId: 'asset-gif-replacement',
      x: 120,
      y: 220,
      width: 640,
      height: 360,
      playing: true,
    });
    expect(next.pages[0]?.elementIds).toEqual(project.pages[0]?.elementIds);
    expect(next.assets['asset-gif-replacement']).toBeDefined();
    expect(project.elements['image-hero']).toMatchObject({ type: 'image', assetId: 'asset-hero' });
  });

  it('toggles image horizontal flip immutably', () => {
    const project = sampleProject.createSampleProject();
    const flipped = new basicCommands.ToggleImageFlipCommand('image-hero').execute(project);
    const unflipped = new basicCommands.ToggleImageFlipCommand('image-hero').execute(flipped);

    expect(flipped.elements['image-hero']).toMatchObject({ type: 'image', flipX: true });
    expect(unflipped.elements['image-hero']).toMatchObject({ type: 'image', flipX: false });
    expect(project.elements['image-hero']).not.toHaveProperty('flipX');
  });

  it('updates image crop and frame immutably', () => {
    const project = sampleProject.createSampleProject();
    const next = new basicCommands.UpdateImageCropCommand('image-hero', {
      x: 75,
      width: 880,
      crop: { x: 0.1, y: 0, width: 0.9, height: 1 },
    }).execute(project);

    expect(next.elements['image-hero']).toMatchObject({
      type: 'image',
      x: 75,
      width: 880,
      crop: { x: 0.1, y: 0, width: 0.9, height: 1 },
    });
    expect(project.elements['image-hero']).not.toHaveProperty('crop');
  });

  it('keeps an image asset when deleting an element if the page background still uses it', () => {
    const project = sampleProject.createSampleProject();
    const command = new basicCommands.DeleteElementCommand('page-1', 'image-hero');
    const next = command.execute({
      ...project,
      pages: project.pages.map((page) => ({
        ...page,
        background: { type: 'asset', assetId: 'asset-hero', colorFallback: '#050d10' },
      })),
    });

    expect(next.elements['image-hero']).toBeUndefined();
    expect(next.assets['asset-hero']).toBeDefined();
  });

  it('removes an unused asset from the project', () => {
    const project = sampleProject.createSampleProject();
    project.assets['asset-unused'] = {
      id: 'asset-unused',
      type: 'image',
      name: 'unused.png',
      mimeType: 'image/png',
      fileName: 'unused.png',
      storage: 'file',
    };
    const next = new basicCommands.RemoveAssetCommand('asset-unused').execute(project);

    expect(next.assets['asset-unused']).toBeUndefined();
    expect(project.assets['asset-unused']).toBeDefined();
  });

  it('does not remove an asset that is still referenced', () => {
    const project = sampleProject.createSampleProject();
    const next = new basicCommands.RemoveAssetCommand('asset-hero').execute(project);

    expect(next).toBe(project);
    expect(next.assets['asset-hero']).toBeDefined();
  });

  it('updates element position, size, and rotation immutably', () => {
    const project = sampleProject.createSampleProject();
    const command = new basicCommands.UpdateElementFrameCommand('image-hero', {
      x: 42,
      y: 84,
      width: 640,
      height: 320,
      rotation: 12,
    });
    const next = command.execute(project);

    expect(next).not.toBe(project);
    expect(next.elements['image-hero']).toMatchObject({
      x: 42,
      y: 84,
      width: 640,
      height: 320,
      rotation: 12,
    });
    expect(project.elements['image-hero']).toMatchObject({
      x: 55,
      y: 200,
      width: 980,
      height: 735,
      rotation: 0,
    });
  });

  it('updates multiple element frames in one immutable command', () => {
    const project = sampleProject.createSampleProject();
    const next = new basicCommands.UpdateElementFramesCommand({
      'image-hero': { x: 100, y: 220 },
      'text-title': { x: 1200, y: 460 },
    }).execute(project);

    expect(next).not.toBe(project);
    expect(next.elements['image-hero']).toMatchObject({ x: 100, y: 220 });
    expect(next.elements['text-title']).toMatchObject({ x: 1200, y: 460 });
    expect(project.elements['image-hero']).toMatchObject({ x: 55, y: 200 });
    expect(project.elements['text-title']).toMatchObject({ x: 1160, y: 440 });
  });

  it('updates text content immutably', () => {
    const project = sampleProject.createSampleProject();
    const command = new basicCommands.UpdateTextContentCommand('text-title', 'Edited headline');
    const next = command.execute(project);

    expect(next).not.toBe(project);
    expect(next.elements['text-title']).toMatchObject({ text: 'Edited headline' });
    expect(project.elements['text-title']).toMatchObject({ text: 'AI Design Revolution' });
  });

  it('preserves imported paragraph runs when an unchanged text editor commits', () => {
    const baseProject = sampleProject.createSampleProject();
    const titleElement = baseProject.elements['text-title'];
    if (!titleElement || titleElement.type !== 'text') {
      throw new Error('Expected the sample project title to be text');
    }
    const project = {
      ...baseProject,
      elements: {
        ...baseProject.elements,
        'text-title': {
          ...titleElement,
          paragraphs: [
            {
              align: titleElement.align,
              fill: titleElement.fill,
              fontFamily: titleElement.fontFamily,
              fontSize: titleElement.fontSize,
              fontStyle: 'normal' as const,
              fontWeight: titleElement.fontWeight,
              indent: 0,
              lineHeight: titleElement.lineHeight ?? 1.05,
              marginLeft: 0,
              spaceAfter: 0,
              spaceBefore: 0,
              text: titleElement.text,
            },
          ],
        },
      },
    };

    const next = new basicCommands.UpdateTextContentCommand('text-title', titleElement.text).execute(
      project,
    );

    expect(next).toBe(project);
    expect(next.elements['text-title']).toMatchObject({ paragraphs: project.elements['text-title'].paragraphs });
  });

  it('updates text style immutably', () => {
    const project = sampleProject.createSampleProject();
    const next = new basicCommands.UpdateElementStyleCommand('text-title', {
      align: 'left',
      fill: '#ffffff',
      fontSize: 72,
      fontWeight: 900,
      opacity: 0.7,
      stroke: '#000000',
      strokeWidth: 6,
    }).execute(project);

    expect(next).not.toBe(project);
    expect(next.elements['text-title']).toMatchObject({
      align: 'left',
      fill: '#ffffff',
      fontSize: 72,
      fontWeight: 900,
      opacity: 0.7,
      stroke: '#000000',
      strokeWidth: 6,
    });
    expect(project.elements['text-title']).toMatchObject({
      align: 'center',
      fill: '#37FD76',
      fontSize: 96,
      opacity: 1,
    });
  });

  it('applies text color to selected character ranges without changing the whole text fill', () => {
    const project = sampleProject.createSampleProject();
    const first = new basicCommands.UpdateElementStyleCommand('text-title', {
      fill: '#FF0000',
      textColorRange: { start: 0, end: 2 },
    }).execute(project);
    const next = new basicCommands.UpdateElementStyleCommand('text-title', {
      fill: '#0000FF',
      textColorRange: { start: 1, end: 4 },
    }).execute(first);

    expect(next.elements['text-title']).toMatchObject({
      fill: '#37FD76',
      colorRanges: [
        { start: 0, end: 1, fill: '#FF0000' },
        { start: 1, end: 4, fill: '#0000FF' },
      ],
    });
    expect(project.elements['text-title']).not.toHaveProperty('colorRanges');
  });

  it('clears shape fill and border style immutably', () => {
    const project = createShapeFixture();
    const next = new basicCommands.UpdateElementStyleCommand('shape-test', {
      fill: null,
      stroke: null,
      strokeWidth: 0,
    }).execute(project);

    expect(next).not.toBe(project);
    expect(next.elements['shape-test']).toMatchObject({
      type: 'shape',
      strokeWidth: 0,
    });
    expect(next.elements['shape-test']).not.toHaveProperty('fill');
    expect(next.elements['shape-test']).not.toHaveProperty('stroke');
    expect(project.elements['shape-test']).toMatchObject({
      fill: '#37FD76',
      stroke: '#FFFFFF',
      strokeWidth: 4,
    });
  });

  it('updates shape line endpoint style immutably', () => {
    const project = createShapeFixture({ shape: 'line' });
    const next = new basicCommands.UpdateElementStyleCommand('shape-test', {
      startEndpoint: 'circle',
      endEndpoint: 'open-arrow',
    }).execute(project);

    expect(next).not.toBe(project);
    expect(next.elements['shape-test']).toMatchObject({
      startEndpoint: 'circle',
      endEndpoint: 'open-arrow',
    });
    expect(project.elements['shape-test']).not.toHaveProperty('startEndpoint');
    expect(project.elements['shape-test']).not.toHaveProperty('endEndpoint');
  });

  it('does not update locked shape style', () => {
    const project = createShapeFixture({ locked: true });
    const next = new basicCommands.UpdateElementStyleCommand('shape-test', {
      fill: null,
      stroke: null,
      strokeWidth: 0,
    }).execute(project);

    expect(next).toBe(project);
    expect(next.elements['shape-test']).toMatchObject({
      fill: '#37FD76',
      stroke: '#FFFFFF',
      strokeWidth: 4,
    });
  });

  it('updates page background immutably', () => {
    const project = sampleProject.createSampleProject();
    const next = new basicCommands.UpdatePageBackgroundCommand('page-1', {
      type: 'color',
      color: '#000000',
    }).execute(project);

    expect(next).not.toBe(project);
    expect(next.pages[0]?.background).toEqual({ type: 'color', color: '#000000' });
    expect(project.pages[0]?.background).toEqual({ type: 'color', color: '#050D10' });
  });

  it('toggles imported layout and master placeholder information across the deck', () => {
    const project = sampleProject.createSampleProject();
    const templateTitle = {
      ...project.elements['text-title']!,
      id: 'template-title',
      text: 'Slide title',
      placeholderRole: 'title' as const,
      importSource: {
        format: 'pptx' as const,
        pageId: 'page-1',
        shapeId: '21',
        source: 'layout' as const,
      },
    };
    const slideTitle = {
      ...templateTitle,
      id: 'slide-title',
      text: 'Real presentation title',
      importSource: { ...templateTitle.importSource, shapeId: '3', source: 'slide' as const },
    };
    const templateBody = {
      ...templateTitle,
      id: 'template-body',
      text: 'Slide body',
      placeholderRole: 'body' as const,
      importSource: {
        ...templateTitle.importSource,
        pageId: 'page-2',
        shapeId: '22',
        source: 'master' as const,
      },
    };
    const { placeholderRole, ...templateArtworkBase } = templateTitle;
    void placeholderRole;
    const layoutArtwork = {
      ...templateArtworkBase,
      id: 'layout-artwork',
      text: 'Company name',
    };
    const withImportedElements: ProjectDocument = {
      ...project,
      elements: {
        ...project.elements,
        [templateTitle.id]: templateTitle,
        [templateBody.id]: templateBody,
        [slideTitle.id]: slideTitle,
        [layoutArtwork.id]: layoutArtwork,
      },
      pages: [
        ...project.pages.map((page) =>
          page.id === 'page-1'
            ? {
                ...page,
                elementIds: [
                  ...page.elementIds,
                  templateTitle.id,
                  slideTitle.id,
                  layoutArtwork.id,
                ],
              }
            : page,
        ),
        {
          ...project.pages[0]!,
          id: 'page-2',
          name: 'Slide 2',
          elementIds: [templateBody.id],
        },
      ],
    };

    const hidden = new basicCommands.SetDeckTemplateInfoVisibilityCommand(false).execute(
      withImportedElements,
    );
    const shown = new basicCommands.SetDeckTemplateInfoVisibilityCommand(true).execute(hidden);

    expect(hidden.elements[templateTitle.id]?.visible).toBe(false);
    expect(hidden.elements[templateBody.id]?.visible).toBe(false);
    expect(hidden.elements[slideTitle.id]?.visible).toBe(true);
    expect(hidden.elements[layoutArtwork.id]?.visible).toBe(true);
    expect(shown.elements[templateTitle.id]?.visible).toBe(true);
    expect(shown.elements[templateBody.id]?.visible).toBe(true);
    expect(withImportedElements.elements[templateTitle.id]?.visible).toBe(true);
  });

  it('sets the active page reveal transition immutably', () => {
    const project = sampleProject.createSampleProject();
    const next = new basicCommands.SetPageTransitionCommand('page-1', {
      effect: 'reveal',
      delayMs: 250,
    }).execute(project);

    expect(next).not.toBe(project);
    expect(next.pages[0]?.transition).toEqual({ effect: 'reveal', delayMs: 250 });
    expect(project.pages[0]?.transition).toBeUndefined();
  });

  it('clears the active page transition immutably', () => {
    const project = sampleProject.createSampleProject();
    const withTransition = new basicCommands.SetPageTransitionCommand('page-1', {
      effect: 'reveal',
      delayMs: 250,
    }).execute(project);
    const next = new basicCommands.ClearPageTransitionCommand('page-1').execute(withTransition);

    expect(next).not.toBe(withTransition);
    expect(next.pages[0]?.transition).toBeUndefined();
    expect(withTransition.pages[0]?.transition).toEqual({ effect: 'reveal', delayMs: 250 });
  });

  it('sets reveal animation builds for selected elements in page layer order', () => {
    const project = sampleProject.createSampleProject();
    const next = new basicCommands.SetElementAnimationBuildsCommand(
      'page-1',
      ['text-title', 'image-hero'],
      (elementId) => `build-${elementId}`,
      { effect: 'reveal', trigger: 'on-click', delayMs: 0 },
    ).execute(project);

    expect(next.pages[0]?.animationBuilds).toEqual([
      {
        id: 'build-image-hero',
        elementId: 'image-hero',
        effect: 'reveal',
        trigger: 'on-click',
        delayMs: 0,
      },
      {
        id: 'build-text-title',
        elementId: 'text-title',
        effect: 'reveal',
        trigger: 'on-click',
        delayMs: 0,
      },
    ]);
    expect(project.pages[0]?.animationBuilds).toBeUndefined();
  });

  it('updates an existing animation build without changing build order or neighboring builds', () => {
    const project = new basicCommands.SetElementAnimationBuildsCommand(
      'page-1',
      ['image-hero', 'text-subtitle', 'text-title'],
      (elementId) => `build-${elementId}`,
      { effect: 'reveal', trigger: 'on-click', delayMs: 0 },
    ).execute(sampleProject.createSampleProject());
    const previousBuilds = project.pages[0]?.animationBuilds;

    const next = new basicCommands.SetElementAnimationBuildsCommand(
      'page-1',
      ['text-subtitle'],
      (elementId) => `replacement-${elementId}`,
      { effect: 'dissolve', trigger: 'after-previous', delayMs: 500 },
    ).execute(project);

    expect(next.pages[0]?.animationBuilds?.map((build) => build.elementId)).toEqual([
      'image-hero',
      'text-subtitle',
      'text-title',
    ]);
    expect(next.pages[0]?.animationBuilds?.[1]).toEqual({
      id: 'build-text-subtitle',
      elementId: 'text-subtitle',
      effect: 'dissolve',
      trigger: 'after-previous',
      delayMs: 500,
    });
    expect(next.pages[0]?.animationBuilds?.[0]).toBe(previousBuilds?.[0]);
    expect(next.pages[0]?.animationBuilds?.[2]).toBe(previousBuilds?.[2]);
  });

  it('removes an element animation build without affecting other builds', () => {
    const project = new basicCommands.SetElementAnimationBuildsCommand(
      'page-1',
      ['image-hero', 'text-title'],
      (elementId) => `build-${elementId}`,
      { effect: 'reveal', trigger: 'on-click', delayMs: 0 },
    ).execute(sampleProject.createSampleProject());
    const next = new basicCommands.ClearElementAnimationBuildCommand(
      'page-1',
      'image-hero',
    ).execute(project);

    expect(next.pages[0]?.animationBuilds).toEqual([
      {
        id: 'build-text-title',
        elementId: 'text-title',
        effect: 'reveal',
        trigger: 'on-click',
        delayMs: 0,
      },
    ]);
  });

  it('reorders element animation builds within the active page', () => {
    const project = new basicCommands.SetElementAnimationBuildsCommand(
      'page-1',
      ['image-hero', 'text-subtitle', 'text-title'],
      (elementId) => `build-${elementId}`,
      { effect: 'reveal', trigger: 'on-click', delayMs: 0 },
    ).execute(sampleProject.createSampleProject());
    const next = new basicCommands.ReorderElementAnimationBuildCommand(
      'page-1',
      'text-title',
      0,
    ).execute(project);

    expect(next.pages[0]?.animationBuilds?.map((build) => build.elementId)).toEqual([
      'text-title',
      'image-hero',
      'text-subtitle',
    ]);
    expect(project.pages[0]?.animationBuilds?.map((build) => build.elementId)).toEqual([
      'image-hero',
      'text-subtitle',
      'text-title',
    ]);
  });

  it('translates multiple unlocked text elements immutably', () => {
    const project = sampleProject.createSampleProject();
    const command = new basicCommands.TranslateTextElementsCommand({
      'text-title': 'Revolucao do Design AI',
      'text-subtitle': 'Automacao criativa local',
    });
    const next = command.execute(project);

    expect(next).not.toBe(project);
    expect(next.elements['text-title']).toMatchObject({ text: 'Revolucao do Design AI' });
    expect(next.elements['text-subtitle']).toMatchObject({ text: 'Automacao criativa local' });
    expect(project.elements['text-title']).toMatchObject({ text: 'AI Design Revolution' });
  });

  it('applies translated text layout patches immutably', () => {
    const project = sampleProject.createSampleProject();
    const next = new basicCommands.TranslateTextElementsCommand({
      'text-title': {
        text: 'Revolucion de diseno AI',
        width: 840,
        x: 1040,
      },
    }).execute(project);

    expect(next.elements['text-title']).toMatchObject({
      text: 'Revolucion de diseno AI',
      width: 840,
      x: 1040,
    });
    expect(project.elements['text-title']).toMatchObject({
      text: 'AI Design Revolution',
      fontSize: 96,
      width: 600,
      x: 1160,
    });
  });

  it('rewrites imported paragraph runs when translating so stale text is not rendered', () => {
    const base = sampleProject.createSampleProject();
    const title = base.elements['text-title']!;
    if (title.type !== 'text') throw new Error('Expected text title.');
    const run = {
      fill: '#37FD76',
      fontFamily: 'Orbitron',
      fontSize: 96,
      fontStyle: 'normal' as const,
      fontWeight: 700,
    };
    const paragraph = {
      ...run,
      align: 'center' as const,
      indent: 0,
      lineHeight: 1.05,
      marginLeft: 0,
      spaceAfter: 0,
      spaceBefore: 0,
    };
    const project = {
      ...base,
      elements: {
        ...base.elements,
        'text-title': {
          ...title,
          text: 'What if…\nWe could',
          colorRanges: [{ start: 0, end: 4, fill: '#FF0000' }],
          paragraphs: [
            { ...paragraph, text: 'What if…', runs: [{ ...run, text: 'What if…' }] },
            {
              ...paragraph,
              text: 'We could',
              runs: [
                { ...run, text: 'We ' },
                { ...run, fill: '#FFFFFF', text: 'could' },
              ],
            },
          ],
        },
        'text-subtitle': {
          ...base.elements['text-subtitle']!,
          paragraphs: [{ ...paragraph, text: 'Old', runs: [{ ...run, text: 'Old' }] }],
        } as typeof title,
      },
    };

    const next = new basicCommands.TranslateTextElementsCommand({
      'text-title': 'E se…\nPudéssemos',
      'text-subtitle': 'Linha um\nLinha dois',
    }).execute(project);

    const translatedTitle = next.elements['text-title'];
    if (translatedTitle?.type !== 'text') throw new Error('Expected text title.');
    expect(translatedTitle.text).toBe('E se…\nPudéssemos');
    expect(translatedTitle.colorRanges).toBeUndefined();
    expect(translatedTitle.paragraphs?.map((item) => item.text)).toEqual(['E se…', 'Pudéssemos']);
    expect(translatedTitle.paragraphs?.[0]?.runs).toEqual([{ ...run, text: 'E se…' }]);
    expect(translatedTitle.paragraphs?.[1]?.runs).toEqual([{ ...run, text: 'Pudéssemos' }]);
    expect(next.elements['text-subtitle']).not.toHaveProperty('paragraphs');
  });

  it('translates speaker notes immutably', () => {
    const project = {
      ...sampleProject.createSampleProject(),
      pages: [
        {
          ...sampleProject.createSampleProject().pages[0]!,
          speakerNotes: 'Original speaker notes',
        },
      ],
    };
    const next = new basicCommands.TranslateSpeakerNotesCommand({
      'page-1': 'Translated speaker notes',
    }).execute(project);

    expect(next).not.toBe(project);
    expect(next.pages[0]?.speakerNotes).toBe('Translated speaker notes');
    expect(project.pages[0]?.speakerNotes).toBe('Original speaker notes');
  });

  it('skips locked text translations', () => {
    const project = {
      ...sampleProject.createSampleProject(),
      elements: {
        ...sampleProject.createSampleProject().elements,
        'text-title': {
          ...sampleProject.createSampleProject().elements['text-title']!,
          locked: true,
        },
      },
    };
    const next = new basicCommands.TranslateTextElementsCommand({
      'text-title': 'Locked translation',
    }).execute(project);

    expect(next).toBe(project);
    expect(next.elements['text-title']).toMatchObject({ text: 'AI Design Revolution' });
  });

  it('reorders an element within the page z-order immutably', () => {
    const project = sampleProject.createSampleProject();
    const command = new basicCommands.ReorderElementCommand('page-1', 'image-hero', 2);
    const next = command.execute(project);

    expect(next).not.toBe(project);
    expect(next.pages[0]?.elementIds).toEqual(['text-subtitle', 'text-title', 'image-hero']);
    expect(project.pages[0]?.elementIds).toEqual(['image-hero', 'text-subtitle', 'text-title']);
  });

  it('moves an element forward and backward in z-order immutably', () => {
    const project = sampleProject.createSampleProject();
    const forward = new basicCommands.SetZOrderCommand('page-1', 'image-hero', 'forward').execute(
      project,
    );
    const backward = new basicCommands.SetZOrderCommand('page-1', 'text-title', 'backward').execute(
      project,
    );

    expect(forward.pages[0]?.elementIds).toEqual(['text-subtitle', 'image-hero', 'text-title']);
    expect(backward.pages[0]?.elementIds).toEqual(['image-hero', 'text-title', 'text-subtitle']);
    expect(project.pages[0]?.elementIds).toEqual(['image-hero', 'text-subtitle', 'text-title']);
  });

  it('sets element visibility and lock state immutably', () => {
    const project = sampleProject.createSampleProject();
    const hidden = new basicCommands.SetElementVisibilityCommand('image-hero', false).execute(
      project,
    );
    const locked = new basicCommands.SetElementLockCommand('image-hero', true).execute(hidden);

    expect(hidden.elements['image-hero']).toMatchObject({ visible: false });
    expect(locked.elements['image-hero']).toMatchObject({ locked: true, visible: false });
    expect(project.elements['image-hero']).toMatchObject({ locked: false, visible: true });
  });

  it('adds an imported image as the topmost layer', () => {
    const project = sampleProject.createSampleProject();
    const command = new basicCommands.AddImageElementCommand('page-1', {
      asset: {
        id: 'asset-imported',
        type: 'image',
        name: 'Imported image',
        mimeType: 'image/png',
        objectUrl: 'data:image/png;base64,abc',
      },
      element: {
        id: 'image-imported',
        type: 'image',
        assetId: 'asset-imported',
        x: 480,
        y: 240,
        width: 960,
        height: 540,
        rotation: 0,
        locked: false,
        opacity: 1,
        visible: true,
      },
    });
    const next = command.execute(project);

    expect(next.assets['asset-imported']).toMatchObject({ objectUrl: 'data:image/png;base64,abc' });
    expect(next.elements['image-imported']).toMatchObject({ assetId: 'asset-imported' });
    expect(next.pages[0]?.elementIds.at(-1)).toBe('image-imported');
    expect(project.assets['asset-imported']).toBeUndefined();
  });

  it('adds imported GIF and video elements as topmost animated media layers', () => {
    const project = sampleProject.createSampleProject();
    const withGif = new basicCommands.AddMediaElementCommand('page-1', {
      asset: {
        id: 'asset-gif',
        type: 'gif',
        name: 'Looping animation',
        mimeType: 'image/gif',
        objectUrl: 'data:image/gif;base64,abc',
      },
      element: {
        id: 'gif-imported',
        type: 'gif',
        assetId: 'asset-gif',
        x: 480,
        y: 240,
        width: 640,
        height: 360,
        rotation: 0,
        locked: false,
        opacity: 1,
        visible: true,
        playing: true,
      },
    }).execute(project);
    const next = new basicCommands.AddMediaElementCommand('page-1', {
      asset: {
        id: 'asset-video',
        type: 'video',
        name: 'Demo clip',
        mimeType: 'video/mp4',
        objectUrl: 'data:video/mp4;base64,abc',
      },
      element: {
        id: 'video-imported',
        type: 'video',
        assetId: 'asset-video',
        x: 500,
        y: 260,
        width: 800,
        height: 450,
        rotation: 0,
        locked: false,
        opacity: 1,
        visible: true,
        loop: true,
        controls: true,
        muted: true,
        autoplayInPreview: true,
        trimStartSeconds: 2,
        trimEndSeconds: 8,
      },
    }).execute(withGif);

    expect(next.assets['asset-gif']).toMatchObject({ type: 'gif', mimeType: 'image/gif' });
    expect(next.assets['asset-video']).toMatchObject({ type: 'video', mimeType: 'video/mp4' });
    expect(next.elements['gif-imported']).toMatchObject({ type: 'gif', playing: true });
    expect(next.elements['video-imported']).toMatchObject({
      type: 'video',
      loop: true,
      controls: true,
      muted: true,
      autoplayInPreview: true,
      trimStartSeconds: 2,
      trimEndSeconds: 8,
    });
    expect(next.pages[0]?.elementIds.slice(-2)).toEqual(['gif-imported', 'video-imported']);
  });

  it('updates animated media playback settings immutably', () => {
    const project = new basicCommands.AddMediaElementCommand('page-1', {
      asset: {
        id: 'asset-video',
        type: 'video',
        name: 'Demo clip',
        mimeType: 'video/mp4',
        objectUrl: 'blob:video',
      },
      element: {
        id: 'video-imported',
        type: 'video',
        assetId: 'asset-video',
        x: 0,
        y: 0,
        width: 640,
        height: 360,
        rotation: 0,
        locked: false,
        opacity: 1,
        visible: true,
        loop: false,
        controls: false,
        muted: false,
        autoplayInPreview: false,
        trimStartSeconds: 0,
      },
    }).execute(sampleProject.createSampleProject());

    const next = new basicCommands.UpdateMediaPlaybackCommand('video-imported', {
      loop: true,
      controls: true,
      muted: true,
      autoplayInPreview: true,
      trimStartSeconds: 1.5,
      trimEndSeconds: 9.25,
    }).execute(project);

    expect(next.elements['video-imported']).toMatchObject({
      type: 'video',
      loop: true,
      controls: true,
      muted: true,
      autoplayInPreview: true,
      trimStartSeconds: 1.5,
      trimEndSeconds: 9.25,
    });
    expect(project.elements['video-imported']).toMatchObject({
      type: 'video',
      loop: false,
      controls: false,
      muted: false,
      autoplayInPreview: false,
      trimStartSeconds: 0,
    });
  });

  it('adds multiple pasted elements as topmost layers', () => {
    const project = sampleProject.createSampleProject();
    const title = project.elements['text-title']!;
    const subtitle = project.elements['text-subtitle']!;
    const command = new basicCommands.AddElementsCommand('page-1', [
      { ...title, id: 'text-title-pasted', x: title.x + 32, y: title.y + 32 },
      { ...subtitle, id: 'text-subtitle-pasted', x: subtitle.x + 32, y: subtitle.y + 32 },
    ]);
    const next = command.execute(project);

    expect(next.elements['text-title-pasted']).toMatchObject({ x: title.x + 32, y: title.y + 32 });
    expect(next.elements['text-subtitle-pasted']).toMatchObject({
      x: subtitle.x + 32,
      y: subtitle.y + 32,
    });
    expect(next.pages[0]?.elementIds.slice(-2)).toEqual([
      'text-title-pasted',
      'text-subtitle-pasted',
    ]);
    expect(project.elements['text-title-pasted']).toBeUndefined();
  });

  it('duplicates a page with cloned unlocked elements after the source page', () => {
    const project = new basicCommands.SetElementAnimationBuildsCommand(
      'page-1',
      ['image-hero', 'text-title'],
      (elementId) => `build-${elementId}`,
      { effect: 'reveal', trigger: 'on-click', delayMs: 0 },
    ).execute(sampleProject.createSampleProject());
    const next = new basicCommands.DuplicatePageCommand(
      'page-1',
      'page-copy',
      (elementId) => `${elementId}-page-copy`,
    ).execute(project);

    expect(next.pages).toHaveLength(2);
    expect(next.pages[1]).toMatchObject({
      id: 'page-copy',
      name: 'Slide 2',
      visible: true,
    });
    expect(next.pages[1]?.elementIds).toEqual([
      'image-hero-page-copy',
      'text-subtitle-page-copy',
      'text-title-page-copy',
    ]);
    expect(next.elements['text-title-page-copy']).toMatchObject({
      id: 'text-title-page-copy',
      text: 'AI Design Revolution',
      locked: false,
    });
    expect(next.pages[1]?.animationBuilds).toEqual([
      {
        id: 'build-image-hero-page-copy',
        elementId: 'image-hero-page-copy',
        effect: 'reveal',
        trigger: 'on-click',
        delayMs: 0,
      },
      {
        id: 'build-text-title-page-copy',
        elementId: 'text-title-page-copy',
        effect: 'reveal',
        trigger: 'on-click',
        delayMs: 0,
      },
    ]);
    expect(project.pages).toHaveLength(1);
  });

  it('deletes a page, its elements, and orphaned assets while preserving other pages', () => {
    const project = sampleProject.createSampleProject();
    const duplicate = new basicCommands.DuplicatePageCommand(
      'page-1',
      'page-copy',
      (elementId) => `${elementId}-copy`,
    ).execute(project);
    const next = new basicCommands.DeletePageCommand('page-1').execute(duplicate);

    expect(next.pages).toHaveLength(1);
    expect(next.pages[0]?.id).toBe('page-copy');
    expect(next.elements['image-hero']).toBeUndefined();
    expect(next.assets['asset-hero']).toBeDefined();
  });

  it('does not delete the last remaining page', () => {
    const project = sampleProject.createSampleProject();
    const next = new basicCommands.DeletePageCommand('page-1').execute(project);

    expect(next).toBe(project);
  });

  it('reorders, renames, and hides pages immutably', () => {
    const project = new basicCommands.DuplicatePageCommand(
      'page-1',
      'page-copy',
      (elementId) => `${elementId}-copy`,
    ).execute(sampleProject.createSampleProject());
    const reordered = new basicCommands.ReorderPageCommand('page-copy', 0).execute(project);
    const renamed = new basicCommands.RenamePageCommand('page-copy', 'Launch Slide').execute(
      reordered,
    );
    const hidden = new basicCommands.SetPageVisibilityCommand('page-copy', false).execute(renamed);

    expect(reordered.pages.map((page) => page.id)).toEqual(['page-copy', 'page-1']);
    expect(renamed.pages[0]?.name).toBe('Launch Slide');
    expect(hidden.pages[0]).toMatchObject({ id: 'page-copy', visible: false });
    expect(project.pages.map((page) => page.id)).toEqual(['page-1', 'page-copy']);
  });

  it('applies a slide layout without deleting user-authored elements', () => {
    const project = createTemplateFixture();
    const next = new basicCommands.ApplySlideLayoutCommand('page-1', 'layout-title').execute(
      project,
    );

    expect(next.pages[0]).toMatchObject({
      id: 'page-1',
      layoutId: 'layout-title',
    });
    expect(next.pages[0]?.elementIds).toEqual(project.pages[0]?.elementIds);
    expect(next.elements['layout-title-text']).toBeUndefined();
    expect(next.elements['layout-body-text']).toBeUndefined();
  });

  it('fits slide title and subtitle text into the applied layout placeholders', () => {
    const project = createTemplateFixture();
    const next = new basicCommands.ApplySlideLayoutCommand('page-1', 'layout-title').execute(
      project,
    );

    expect(next.pages[0]?.elementIds).toEqual(project.pages[0]?.elementIds);
    expect(next.elements['text-title']).toMatchObject({
      id: 'text-title',
      type: 'text',
      text: 'AI Design Revolution',
      x: 96,
      y: 96,
      width: 640,
      height: 120,
      fontFamily: 'Orbitron',
      fontSize: 96,
      fontWeight: 800,
      fill: '#37FD76',
      align: 'left',
      placeholderRole: 'title',
    });
    expect(next.elements['text-subtitle']).toMatchObject({
      id: 'text-subtitle',
      type: 'text',
      text: 'Browser-native creative automation',
      x: 128,
      y: 300,
      width: 980,
      height: 180,
      opacity: 0.86,
      fontFamily: 'Open Sans',
      fontSize: 40,
      fontWeight: 600,
      fill: '#FFFFFF',
      align: 'center',
      verticalAlign: 'middle',
      placeholderRole: 'body',
    });
    expect(next.elements['image-hero']).toEqual(project.elements['image-hero']);
  });

  it('creates editable placeholder text when applying a layout to an empty slide', () => {
    const project = {
      ...createTemplateFixture(),
      pages: [
        {
          id: 'page-empty',
          name: 'Empty slide',
          width: 1920,
          height: 1080,
          background: { type: 'color' as const, color: '#000000' },
          elementIds: [],
        },
      ],
      elements: {},
    };
    const next = new basicCommands.ApplySlideLayoutCommand('page-empty', 'layout-title').execute(
      project,
    );

    expect(next.pages[0]).toMatchObject({
      id: 'page-empty',
      layoutId: 'layout-title',
      elementIds: ['page-empty-layout-title-text', 'page-empty-layout-body-text'],
    });
    expect(next.elements['page-empty-layout-title-text']).toMatchObject({
      type: 'text',
      text: 'Template title',
      x: 96,
      y: 96,
      width: 640,
      height: 120,
      placeholderRole: 'title',
    });
    expect(next.elements['page-empty-layout-title-text']).not.toHaveProperty('templateSource');
    expect(next.elements['page-empty-layout-body-text']).toMatchObject({
      type: 'text',
      text: 'Template body',
      x: 128,
      y: 300,
      width: 980,
      height: 180,
      placeholderRole: 'body',
    });
    expect(next.slideLayouts?.['layout-title']?.elements['layout-title-text']).toHaveProperty(
      'templateSource',
    );
  });

  it('adds editable text placeholders for layout slots missing from a populated slide', () => {
    const project = createTemplateFixture();
    const { 'text-subtitle': removedSubtitle, ...elements } = project.elements;
    void removedSubtitle;
    const partialProject = {
      ...project,
      elements,
      pages: project.pages.map((page) =>
        page.id === 'page-1'
          ? { ...page, elementIds: page.elementIds.filter((elementId) => elementId !== 'text-subtitle') }
          : page,
      ),
    };
    const next = new basicCommands.ApplySlideLayoutCommand('page-1', 'layout-title').execute(
      partialProject,
    );

    expect(next.pages[0]?.elementIds).toEqual([
      'image-hero',
      'text-title',
      'page-1-layout-body-text',
    ]);
    expect(next.elements['text-title']).toMatchObject({
      text: 'AI Design Revolution',
      x: 96,
      y: 96,
      placeholderRole: 'title',
    });
    expect(next.elements['page-1-layout-body-text']).toMatchObject({
      type: 'text',
      text: 'Template body',
      x: 128,
      y: 300,
      width: 980,
      height: 180,
      placeholderRole: 'body',
    });
    expect(next.elements['page-1-layout-title-text']).toBeUndefined();
  });

  it('applies a theme without creating slide elements from template text', () => {
    const project = createTemplateFixture();
    const next = new basicCommands.ApplyThemeCommand('theme-studio').execute(project);

    expect(next.themeId).toBe('theme-studio');
    expect(next.elements['layout-title-text']).toBeUndefined();
    expect(next.slideLayouts?.['layout-title']?.elements['layout-title-text']).toMatchObject({
      text: 'Template title',
      templateSource: { layoutId: 'layout-title', type: 'layout' },
    });
  });
});
