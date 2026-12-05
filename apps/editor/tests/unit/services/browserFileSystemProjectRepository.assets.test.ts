import { afterEach, vi } from 'vitest';
import type { ProjectDocument } from '../../../src/domain/documents/model';
import { sampleProject } from '../../../src/domain/projects/sampleProject';
import {
  BrowserFileSystemProjectRepository,
  type RecentProjectHandleStore,
} from '../../../src/services/storage/browserFileSystemProjectRepository';

class MockWritable {
  constructor(private readonly onClose: (value: string | Blob) => void) {}
  private value: string | Blob = '';
  write(value: string | Blob): Promise<void> {
    this.value = value;
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.onClose(this.value);
    return Promise.resolve();
  }
}

class MockFileHandle {
  constructor(
    private readonly name: string,
    private readonly files: Map<string, string | Blob>,
  ) {}
  createWritable(): Promise<MockWritable> {
    return Promise.resolve(new MockWritable((value) => this.files.set(this.name, value)));
  }
  getFile(): Promise<{ text: () => Promise<string>; type: string }> {
    const value = this.files.get(this.name);
    if (value === undefined) return Promise.reject(new DOMException('Not found', 'NotFoundError'));
    if (typeof value === 'string')
      return Promise.resolve({ text: () => Promise.resolve(value), type: 'application/json' });
    return Promise.resolve(value);
  }
}

class MockDirectoryHandle {
  readonly files = new Map<string, string | Blob>();
  readonly directories = new Map<string, MockDirectoryHandle>();
  getFileHandle(name: string, options?: { create?: boolean }): Promise<MockFileHandle> {
    if (!options?.create && !this.files.has(name))
      throw new DOMException('Not found', 'NotFoundError');
    return Promise.resolve(new MockFileHandle(name, this.files));
  }
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<MockDirectoryHandle> {
    if (!this.directories.has(name)) {
      if (!options?.create) throw new DOMException('Not found', 'NotFoundError');
      this.directories.set(name, new MockDirectoryHandle());
    }
    return Promise.resolve(this.directories.get(name)!);
  }
  removeEntry(name: string): Promise<void> {
    this.files.delete(name);
    this.directories.delete(name);
    return Promise.resolve();
  }
  async *entries(): AsyncIterableIterator<[string, { kind: 'file' | 'directory'; name: string }]> {
    await Promise.resolve();
    for (const name of this.files.keys()) yield [name, { kind: 'file', name }];
    for (const name of this.directories.keys()) yield [name, { kind: 'directory', name }];
  }
  queryPermission(): Promise<PermissionState> {
    return Promise.resolve('granted');
  }
  requestPermission(): Promise<PermissionState> {
    return Promise.resolve('granted');
  }
}

class MemoryRecentProjectHandleStore implements RecentProjectHandleStore {
  handle: FileSystemDirectoryHandle | null = null;
  load(): Promise<FileSystemDirectoryHandle | null> {
    return Promise.resolve(this.handle);
  }
  save(handle: FileSystemDirectoryHandle): Promise<void> {
    this.handle = handle;
    return Promise.resolve();
  }
}

describe('BrowserFileSystemProjectRepository asset files', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('moves data URL image assets into assets/ and saves metadata in project.json', async () => {
    const directory = new MockDirectoryHandle();
    const repository = new BrowserFileSystemProjectRepository({
      pickDirectory: () => Promise.resolve(directory as unknown as FileSystemDirectoryHandle),
      recentProjectStore: new MemoryRecentProjectHandleStore(),
    });
    const project = sampleProject.createSampleProject();
    project.assets['asset-hero'] = {
      ...project.assets['asset-hero']!,
      objectUrl: 'data:image/png;base64,aGVsbG8=',
    };

    await repository.saveProject(project);

    const assetsDirectory = directory.directories.get('assets')!;
    expect(assetsDirectory.files.has('asset-hero.png')).toBe(true);
    const savedAssetFile = assetsDirectory.files.get('asset-hero.png');
    expect(savedAssetFile).toBeInstanceOf(Blob);
    expect((savedAssetFile as Blob).type).toBe('image/png');
    expect(await (savedAssetFile as Blob).text()).toBe('hello');
    const savedProject = JSON.parse(
      directory.files.get('project.json') as string,
    ) as ProjectDocument;
    const savedAsset = savedProject.assets['asset-hero'];
    if (!savedAsset) throw new Error('Expected asset-hero to be saved in project.json');
    expect(savedAsset).toMatchObject({
      id: 'asset-hero',
      fileName: 'asset-hero.png',
      storage: 'file',
    });
    expect(savedAsset.objectUrl).toBeUndefined();
  });

  it('hydrates file-backed image assets with object URLs on load', async () => {
    const directory = new MockDirectoryHandle();
    const assetsDirectory = new MockDirectoryHandle();
    directory.directories.set('assets', assetsDirectory);
    assetsDirectory.files.set('asset-hero.png', new Blob(['hello'], { type: 'image/png' }));
    directory.files.set(
      'project.json',
      JSON.stringify({
        ...sampleProject.createSampleProject(),
        assets: {
          'asset-hero': {
            id: 'asset-hero',
            type: 'image',
            name: 'Hero',
            mimeType: 'image/png',
            storage: 'file',
            fileName: 'asset-hero.png',
          },
        },
      }),
    );
    const repository = new BrowserFileSystemProjectRepository({
      pickDirectory: () => Promise.resolve(directory as unknown as FileSystemDirectoryHandle),
      recentProjectStore: new MemoryRecentProjectHandleStore(),
    });

    const loaded = await repository.importProject();

    expect(loaded?.assets['asset-hero']?.objectUrl).toMatch(/^blob:/);
  });

  it('downloads remote image assets on import and saves them as local files', async () => {
    const directory = new MockDirectoryHandle();
    const fetchRemoteAsset = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response('remote image', { headers: { 'content-type': 'image/png' } })),
    );
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('remote image', { headers: { 'content-type': 'image/png' } }),
    );
    const createObjectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:remote-image');
    directory.files.set(
      'project.json',
      JSON.stringify({
        ...sampleProject.createSampleProject(),
        assets: {
          'asset-remote': {
            id: 'asset-remote',
            type: 'image',
            name: 'Remote image',
            mimeType: 'image/png',
            objectUrl: 'https://images.unsplash.com/legacy-photo.png',
            storage: 'remote',
          },
        },
      }),
    );
    const repository = new BrowserFileSystemProjectRepository({
      fetch: fetchRemoteAsset as unknown as typeof fetch,
      pickDirectory: () => Promise.resolve(directory as unknown as FileSystemDirectoryHandle),
      recentProjectStore: new MemoryRecentProjectHandleStore(),
    });

    const loaded = await repository.importProject();
    if (!loaded) throw new Error('Expected project to load');
    await repository.saveProject(loaded);

    expect(fetchRemoteAsset).toHaveBeenCalledTimes(1);
    expect(fetchRemoteAsset.mock.calls[0]?.[0]).toBe('https://images.unsplash.com/legacy-photo.png');
    expect(fetchRemoteAsset.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(createObjectUrl).toHaveBeenCalled();
    expect(loaded.assets['asset-remote']).toMatchObject({
      objectUrl: 'blob:remote-image',
    });
    expect(loaded.assets['asset-remote']?.storage).toBeUndefined();
    const assetsDirectory = directory.directories.get('assets')!;
    expect(await (assetsDirectory.files.get('asset-remote.png') as Blob).text()).toBe(
      'remote image',
    );
    const savedProject = JSON.parse(
      directory.files.get('project.json') as string,
    ) as ProjectDocument;
    expect(savedProject.assets['asset-remote']).toMatchObject({
      fileName: 'asset-remote.png',
      storage: 'file',
    });
    expect(savedProject.assets['asset-remote']?.objectUrl).toBeUndefined();
  });

  it('downloads a still-remote asset once across repeated saved-project reads', async () => {
    const directory = new MockDirectoryHandle();
    const fetchRemoteAsset = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response('remote image', { headers: { 'content-type': 'image/png' } })),
    );
    let objectUrlCount = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      objectUrlCount += 1;
      return `blob:remote-image-${objectUrlCount}`;
    });
    directory.files.set(
      'project.json',
      JSON.stringify({
        ...sampleProject.createSampleProject(),
        assets: {
          'asset-remote': {
            id: 'asset-remote',
            type: 'image',
            name: 'Remote image',
            mimeType: 'image/png',
            objectUrl: 'https://images.unsplash.com/generated-photo.png',
            storage: 'remote',
          },
        },
      }),
    );
    const repository = new BrowserFileSystemProjectRepository({
      fetch: fetchRemoteAsset as unknown as typeof fetch,
      pickDirectory: () => Promise.resolve(directory as unknown as FileSystemDirectoryHandle),
      recentProjectStore: new MemoryRecentProjectHandleStore(),
    });

    await repository.importProject();
    const firstRead = await repository.readPersistedProject();
    const secondRead = await repository.readPersistedProject();

    expect(fetchRemoteAsset).toHaveBeenCalledTimes(1);
    expect(firstRead?.assets['asset-remote']?.objectUrl).toMatch(/^blob:remote-image-/);
    expect(secondRead?.assets['asset-remote']?.objectUrl).toMatch(/^blob:remote-image-/);
    expect(secondRead?.assets['asset-remote']?.objectUrl).not.toBe(
      firstRead?.assets['asset-remote']?.objectUrl,
    );
  });

  it('keeps hydrated file-backed object URLs out of project.json when saved again', async () => {
    const directory = new MockDirectoryHandle();
    const assetsDirectory = new MockDirectoryHandle();
    directory.directories.set('assets', assetsDirectory);
    const assetFile = new Blob(['hello'], { type: 'image/png' });
    assetsDirectory.files.set('asset-hero.png', assetFile);
    directory.files.set(
      'project.json',
      JSON.stringify({
        ...sampleProject.createSampleProject(),
        assets: {
          'asset-hero': {
            id: 'asset-hero',
            type: 'image',
            name: 'Hero',
            mimeType: 'image/png',
            storage: 'file',
            fileName: 'asset-hero.png',
          },
        },
      }),
    );
    const repository = new BrowserFileSystemProjectRepository({
      pickDirectory: () => Promise.resolve(directory as unknown as FileSystemDirectoryHandle),
      recentProjectStore: new MemoryRecentProjectHandleStore(),
    });

    const loaded = await repository.importProject();
    if (!loaded) throw new Error('Expected project to load');
    await repository.saveProject(loaded);

    expect(assetsDirectory.files.get('asset-hero.png')).toBe(assetFile);
    const savedProject = JSON.parse(
      directory.files.get('project.json') as string,
    ) as ProjectDocument;
    const savedAsset = savedProject.assets['asset-hero'];
    if (!savedAsset) throw new Error('Expected asset-hero to be saved in project.json');
    expect(savedAsset).toMatchObject({
      id: 'asset-hero',
      fileName: 'asset-hero.png',
      storage: 'file',
    });
    expect(savedAsset.objectUrl).toBeUndefined();
  });

  it('moves presenter recording audio into recordings and hydrates it on load', async () => {
    const directory = new MockDirectoryHandle();
    const repository = new BrowserFileSystemProjectRepository({
      pickDirectory: () => Promise.resolve(directory as unknown as FileSystemDirectoryHandle),
      recentProjectStore: new MemoryRecentProjectHandleStore(),
    });
    const project: ProjectDocument = {
      ...sampleProject.createSampleProject(),
      recordings: {
        recording1: {
          id: 'recording1',
          name: 'Presenter recording',
          createdAt: '2026-07-18T12:00:00.000Z',
          updatedAt: '2026-07-18T12:00:00.000Z',
          durationMs: 1200,
          modelPresetId: 'web-speech-api',
          audio: {
            mimeType: 'audio/webm;codecs=opus',
            objectUrl: 'data:audio/webm;base64,YXVkaW8=',
            storage: 'inline',
          },
          segments: [
            {
              id: 'segment1',
              text: 'Hello audience',
              startMs: 0,
              endMs: 1200,
              final: true,
            },
          ],
        },
      },
    };
    const createObjectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:recording');

    await repository.saveProject(project);

    const recordingsDirectory = directory.directories.get('recordings')!;
    expect(recordingsDirectory.files.has('recording1.webm')).toBe(true);
    expect(await (recordingsDirectory.files.get('recording1.webm') as Blob).text()).toBe('audio');
    const savedProject = JSON.parse(
      directory.files.get('project.json') as string,
    ) as ProjectDocument;
    expect(savedProject.recordings?.recording1?.audio).toMatchObject({
      fileName: 'recording1.webm',
      storage: 'file',
    });
    expect(savedProject.recordings?.recording1?.audio.objectUrl).toBeUndefined();

    const loaded = await repository.loadProject();

    expect(loaded?.recordings?.recording1?.audio.objectUrl).toBe('blob:recording');
    expect(createObjectUrl).toHaveBeenCalled();
  });

  it('imports a project with missing file-backed assets and records warnings', async () => {
    const directory = new MockDirectoryHandle();
    directory.files.set(
      'project.json',
      JSON.stringify({
        ...sampleProject.createSampleProject(),
        assets: {
          'asset-hero': {
            id: 'asset-hero',
            type: 'image',
            name: 'Hero',
            mimeType: 'image/png',
            storage: 'file',
            fileName: 'missing.png',
          },
        },
      }),
    );
    const repository = new BrowserFileSystemProjectRepository({
      pickDirectory: () => Promise.resolve(directory as unknown as FileSystemDirectoryHandle),
      recentProjectStore: new MemoryRecentProjectHandleStore(),
    });

    const importedProject = await repository.importProject();

    expect(importedProject?.assets['asset-hero']).toMatchObject({
      fileName: 'missing.png',
      storage: 'file',
    });
    expect(importedProject?.importWarnings).toEqual([
      {
        code: 'missing-local-file',
        message:
          'The imported project references a missing asset file: missing.png. That content will remain unavailable until the file is restored.',
        severity: 'warning',
      },
    ]);
  });

  it('moves blob URL image assets into assets/ and saves metadata in project.json', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      blob: () => Promise.resolve(new Blob(['generated'], { type: 'image/png' })),
    } as Response);
    const directory = new MockDirectoryHandle();
    const repository = new BrowserFileSystemProjectRepository({
      pickDirectory: () => Promise.resolve(directory as unknown as FileSystemDirectoryHandle),
      recentProjectStore: new MemoryRecentProjectHandleStore(),
    });
    const project = sampleProject.createSampleProject();
    project.assets['asset-generated'] = {
      id: 'asset-generated',
      type: 'image',
      name: 'Generated image',
      mimeType: 'image/png',
      objectUrl: 'blob:generated-image',
    };
    project.elements['image-generated'] = {
      id: 'image-generated',
      type: 'image',
      assetId: 'asset-generated',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      rotation: 0,
      locked: false,
      visible: true,
      opacity: 1,
    };
    project.pages[0]?.elementIds.push('image-generated');

    await repository.saveProject(project);

    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(globalThis.fetch).mock.calls[0]?.[0]).toBe('blob:generated-image');
    expect(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    const assetsDirectory = directory.directories.get('assets')!;
    expect(assetsDirectory.files.has('asset-generated.png')).toBe(true);
    const savedAssetFile = assetsDirectory.files.get('asset-generated.png');
    expect(savedAssetFile).toBeInstanceOf(Blob);
    expect(await (savedAssetFile as Blob).text()).toBe('generated');
    const savedProject = JSON.parse(
      directory.files.get('project.json') as string,
    ) as ProjectDocument;
    const savedAsset = savedProject.assets['asset-generated'];
    if (!savedAsset) throw new Error('Expected asset-generated to be saved in project.json');
    expect(savedAsset).toMatchObject({
      id: 'asset-generated',
      fileName: 'asset-generated.png',
      storage: 'file',
    });
    expect(savedAsset.objectUrl).toBeUndefined();
  });

  it('moves GIF and video assets into assets/ with media file extensions', async () => {
    const directory = new MockDirectoryHandle();
    const repository = new BrowserFileSystemProjectRepository({
      pickDirectory: () => Promise.resolve(directory as unknown as FileSystemDirectoryHandle),
      recentProjectStore: new MemoryRecentProjectHandleStore(),
    });
    const project = sampleProject.createSampleProject();
    project.assets['asset-gif'] = {
      id: 'asset-gif',
      type: 'gif',
      name: 'Animation',
      mimeType: 'image/gif',
      objectUrl: 'data:image/gif;base64,Z2lm',
    };
    project.assets['asset-video'] = {
      id: 'asset-video',
      type: 'video',
      name: 'Clip',
      mimeType: 'video/mp4',
      objectUrl: 'data:video/mp4;base64,bXA0',
    };
    project.elements['gif-imported'] = {
      id: 'gif-imported',
      type: 'gif',
      assetId: 'asset-gif',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      rotation: 0,
      locked: false,
      visible: true,
      opacity: 1,
      playing: true,
    };
    project.elements['video-imported'] = {
      id: 'video-imported',
      type: 'video',
      assetId: 'asset-video',
      x: 0,
      y: 0,
      width: 160,
      height: 90,
      rotation: 0,
      locked: false,
      visible: true,
      opacity: 1,
      loop: true,
      controls: true,
      muted: true,
      autoplayInPreview: true,
      trimStartSeconds: 1,
      trimEndSeconds: 4,
    };
    project.pages[0]?.elementIds.push('gif-imported', 'video-imported');

    await repository.saveProject(project);

    const assetsDirectory = directory.directories.get('assets')!;
    expect(assetsDirectory.files.has('asset-gif.gif')).toBe(true);
    expect(assetsDirectory.files.has('asset-video.mp4')).toBe(true);
    const savedProject = JSON.parse(
      directory.files.get('project.json') as string,
    ) as ProjectDocument;
    expect(savedProject.assets['asset-gif']).toMatchObject({
      type: 'gif',
      fileName: 'asset-gif.gif',
      storage: 'file',
    });
    expect(savedProject.assets['asset-video']).toMatchObject({
      type: 'video',
      fileName: 'asset-video.mp4',
      storage: 'file',
    });
    expect(savedProject.assets['asset-gif']?.objectUrl).toBeUndefined();
    expect(savedProject.assets['asset-video']?.objectUrl).toBeUndefined();
  });

  it('keeps unreferenced file-backed assets in project metadata and assets folder on save', async () => {
    const directory = new MockDirectoryHandle();
    const assetsDirectory = new MockDirectoryHandle();
    directory.directories.set('assets', assetsDirectory);
    assetsDirectory.files.set('asset-stale.png', new Blob(['stale'], { type: 'image/png' }));
    const repository = new BrowserFileSystemProjectRepository({
      pickDirectory: () => Promise.resolve(directory as unknown as FileSystemDirectoryHandle),
      recentProjectStore: new MemoryRecentProjectHandleStore(),
    });
    const project = sampleProject.createSampleProject();
    project.assets['asset-stale'] = {
      id: 'asset-stale',
      type: 'image',
      name: 'Stale image',
      mimeType: 'image/png',
      storage: 'file',
      fileName: 'asset-stale.png',
    };

    await repository.saveProject(project);

    const savedProject = JSON.parse(
      directory.files.get('project.json') as string,
    ) as ProjectDocument;
    expect(savedProject.assets['asset-stale']).toMatchObject({
      id: 'asset-stale',
      fileName: 'asset-stale.png',
      storage: 'file',
    });
    expect(assetsDirectory.files.has('asset-stale.png')).toBe(true);
  });

  it('removes asset files that no longer have project metadata on save', async () => {
    const directory = new MockDirectoryHandle();
    const assetsDirectory = new MockDirectoryHandle();
    directory.directories.set('assets', assetsDirectory);
    assetsDirectory.files.set('asset-removed.png', new Blob(['removed'], { type: 'image/png' }));
    const repository = new BrowserFileSystemProjectRepository({
      pickDirectory: () => Promise.resolve(directory as unknown as FileSystemDirectoryHandle),
      recentProjectStore: new MemoryRecentProjectHandleStore(),
    });

    await repository.saveProject(sampleProject.createSampleProject());

    expect(assetsDirectory.files.has('asset-removed.png')).toBe(false);
  });

  it('keeps image asset files that are still referenced by version history', async () => {
    const directory = new MockDirectoryHandle();
    const repository = new BrowserFileSystemProjectRepository({
      pickDirectory: () => Promise.resolve(directory as unknown as FileSystemDirectoryHandle),
      recentProjectStore: new MemoryRecentProjectHandleStore(),
    });
    const createObjectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:history-image');
    const projectWithImage = sampleProject.createBlankProject();
    projectWithImage.assets['asset-history-image'] = {
      id: 'asset-history-image',
      type: 'image',
      name: 'History image',
      mimeType: 'image/png',
      objectUrl: 'data:image/png;base64,aGlzdG9yeQ==',
    };
    projectWithImage.elements['image-history'] = {
      id: 'image-history',
      type: 'image',
      assetId: 'asset-history-image',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      rotation: 0,
      locked: false,
      visible: true,
      opacity: 1,
    };
    projectWithImage.pages[0]?.elementIds.push('image-history');

    await repository.saveProject(projectWithImage);
    const version = await repository.saveVersion(projectWithImage, {
      previousProject: sampleProject.createBlankProject(),
    });
    await repository.saveProject({
      ...projectWithImage,
      assets: {},
      elements: {},
      pages: projectWithImage.pages.map((page) => ({ ...page, elementIds: [] })),
    });

    const assetsDirectory = directory.directories.get('assets')!;
    expect(assetsDirectory.files.has('asset-history-image.png')).toBe(true);
    const loadedVersion = await repository.loadVersion(version.id);
    expect(loadedVersion?.assets['asset-history-image']?.objectUrl).toBe('blob:history-image');
    expect(createObjectUrl).toHaveBeenCalled();
  });

  it('copies file-backed assets into a new folder without overwriting local edits', async () => {
    const sourceParent = new MockDirectoryHandle();
    const destinationParent = new MockDirectoryHandle();
    const copiedDeck = new MockDirectoryHandle();
    const copiedAssets = new MockDirectoryHandle();
    destinationParent.directories.set('Copied Deck', copiedDeck);
    copiedDeck.directories.set('assets', copiedAssets);
    copiedAssets.files.set('asset-edited.png', new Blob(['local-edit'], { type: 'image/png' }));
    const repository = new BrowserFileSystemProjectRepository({
      pickDirectory: vi
        .fn()
        .mockResolvedValueOnce(sourceParent)
        .mockResolvedValueOnce(destinationParent),
      recentProjectStore: new MemoryRecentProjectHandleStore(),
    });
    const project = {
      ...sampleProject.createSampleProject(),
      name: 'Source Deck',
      assets: {
        'asset-hero': {
          id: 'asset-hero',
          type: 'image' as const,
          name: 'Hero',
          mimeType: 'image/png',
          storage: 'file' as const,
          fileName: 'asset-hero.png',
        },
        'asset-edited': {
          id: 'asset-edited',
          type: 'image' as const,
          name: 'Edited',
          mimeType: 'image/png',
          storage: 'file' as const,
          fileName: 'asset-edited.png',
        },
        'asset-missing': {
          id: 'asset-missing',
          type: 'image' as const,
          name: 'Missing',
          mimeType: 'image/png',
          storage: 'file' as const,
          fileName: 'asset-missing.png',
        },
      },
      fonts: {
        'font-body': {
          id: 'font-body',
          family: 'Body',
          requestedFamily: 'Body',
          source: 'uploaded' as const,
          fontStyle: 'normal' as const,
          fontWeight: 400,
          mimeType: 'font/ttf' as const,
          fileName: 'body.ttf',
          storage: 'file' as const,
        },
      },
      recordings: {
        recording1: {
          id: 'recording1',
          name: 'Talk',
          createdAt: '2026-09-23T12:00:00.000Z',
          updatedAt: '2026-09-23T12:00:00.000Z',
          durationMs: 1000,
          modelPresetId: 'web-speech-api',
          audio: {
            mimeType: 'audio/webm',
            fileName: 'recording1.webm',
            storage: 'file' as const,
          },
          transcriptFileName: 'recording1.transcript.json',
          segments: [],
        },
      },
    };

    await repository.saveProject(project, { projectDirectoryName: 'Source Deck' });
    const sourceDeck = sourceParent.directories.get('Source Deck')!;
    const sourceAssets = sourceDeck.directories.get('assets')!;
    sourceAssets.files.set('asset-hero.png', new Blob(['source-bytes'], { type: 'image/png' }));
    sourceAssets.files.set('asset-edited.png', new Blob(['old-bytes'], { type: 'image/png' }));
    sourceDeck.directories.get('fonts')!.files.set('body.ttf', new Blob(['font-bytes']));
    sourceDeck.directories
      .get('recordings')!
      .files.set('recording1.webm', new Blob(['audio-bytes']));
    sourceDeck.directories
      .get('recordings')!
      .files.set('recording1.transcript.json', new Blob(['{"segments":[]}']));

    await repository.saveProjectAs(
      { ...project, id: 'project-copy', name: 'Copied Deck' },
      { projectDirectoryName: 'Copied Deck' },
    );

    expect(await (copiedAssets.files.get('asset-hero.png') as Blob).text()).toBe('source-bytes');
    expect(await (copiedAssets.files.get('asset-edited.png') as Blob).text()).toBe('local-edit');
    expect(copiedAssets.files.has('asset-missing.png')).toBe(false);
    expect(await (copiedDeck.directories.get('fonts')!.files.get('body.ttf') as Blob).text()).toBe(
      'font-bytes',
    );
    expect(
      await (copiedDeck.directories.get('recordings')!.files.get('recording1.webm') as Blob).text(),
    ).toBe('audio-bytes');
    expect(
      await (
        copiedDeck.directories.get('recordings')!.files.get('recording1.transcript.json') as Blob
      ).text(),
    ).toBe('{"segments":[]}');
    expect(sourceAssets.files.has('asset-hero.png')).toBe(true);
  });

  it('copies file-backed assets before deleting a renamed project folder', async () => {
    const parent = new MockDirectoryHandle();
    const repository = new BrowserFileSystemProjectRepository({
      pickDirectory: () => Promise.resolve(parent as unknown as FileSystemDirectoryHandle),
      recentProjectStore: new MemoryRecentProjectHandleStore(),
    });
    const project = {
      ...sampleProject.createSampleProject(),
      name: 'Source Deck',
      assets: {
        'asset-hero': {
          id: 'asset-hero',
          type: 'image' as const,
          name: 'Hero',
          mimeType: 'image/png',
          storage: 'file' as const,
          fileName: 'asset-hero.png',
        },
      },
    };

    await repository.saveProject(project, { projectDirectoryName: 'Source Deck' });
    parent.directories
      .get('Source Deck')!
      .directories.get('assets')!
      .files.set('asset-hero.png', new Blob(['source-bytes'], { type: 'image/png' }));

    await repository.saveProject({ ...project, name: 'Renamed Deck' });

    expect(parent.directories.has('Source Deck')).toBe(false);
    const renamedAssets = parent.directories.get('Renamed Deck')!.directories.get('assets')!;
    expect(await (renamedAssets.files.get('asset-hero.png') as Blob).text()).toBe('source-bytes');
  });

  it('does not copy recordings, transcripts, or history when duplicating a project folder', async () => {
    const sourceParent = new MockDirectoryHandle();
    const destinationParent = new MockDirectoryHandle();
    const repository = new BrowserFileSystemProjectRepository({
      pickDirectory: vi
        .fn()
        .mockResolvedValueOnce(sourceParent)
        .mockResolvedValueOnce(destinationParent),
      recentProjectStore: new MemoryRecentProjectHandleStore(),
    });
    const project = {
      ...sampleProject.createSampleProject(),
      name: 'Source Deck',
      assets: {
        'asset-hero': {
          id: 'asset-hero',
          type: 'image' as const,
          name: 'Hero',
          mimeType: 'image/png',
          storage: 'file' as const,
          fileName: 'asset-hero.png',
        },
      },
      recordings: {
        recording1: {
          id: 'recording1',
          name: 'Talk',
          createdAt: '2026-09-23T12:00:00.000Z',
          updatedAt: '2026-09-23T12:00:00.000Z',
          durationMs: 1000,
          modelPresetId: 'web-speech-api',
          audio: {
            mimeType: 'audio/webm',
            fileName: 'recording1.webm',
            storage: 'file' as const,
          },
          transcriptFileName: 'recording1.transcript.json',
          segments: [],
        },
      },
    };

    await repository.saveProject(project, { projectDirectoryName: 'Source Deck' });
    const sourceDeck = sourceParent.directories.get('Source Deck')!;
    sourceDeck.directories
      .get('assets')!
      .files.set('asset-hero.png', new Blob(['source-bytes'], { type: 'image/png' }));
    sourceDeck.directories
      .get('recordings')!
      .files.set('recording1.webm', new Blob(['audio-bytes']));
    sourceDeck.directories
      .get('recordings')!
      .files.set('recording1.transcript.json', new Blob(['{"segments":[]}']));
    const history = new MockDirectoryHandle();
    sourceDeck.directories.set('history', history);
    history.files.set('manifest.json', '{"versions":["old"]}');

    await repository.saveProjectAs(
      { ...project, id: 'project-copy', name: 'Copied Deck' },
      { duplicate: true, projectDirectoryName: 'Copied Deck' },
    );

    const copiedDeck = destinationParent.directories.get('Copied Deck')!;
    const savedProject = JSON.parse(copiedDeck.files.get('project.json') as string) as ProjectDocument;
    expect(await (copiedDeck.directories.get('assets')!.files.get('asset-hero.png') as Blob).text()).toBe(
      'source-bytes',
    );
    expect(savedProject).not.toHaveProperty('recordings');
    expect(copiedDeck.directories.get('recordings')!.files.has('recording1.webm')).toBe(false);
    expect(copiedDeck.directories.get('recordings')!.files.has('recording1.transcript.json')).toBe(
      false,
    );
    expect(copiedDeck.directories.has('history')).toBe(false);
    expect(sourceDeck.directories.get('recordings')!.files.has('recording1.webm')).toBe(true);
    expect(history.files.has('manifest.json')).toBe(true);
  });
});
