import { vi } from 'vitest';
import { assetFileUtils } from '../../../src/services/storage/assetFileUtils';

describe('assetFileUtils.createRemoteAssetBlobCache', () => {
  it('shares one download between concurrent and later loads of the same URL', async () => {
    const cache = assetFileUtils.createRemoteAssetBlobCache();
    const blob = new Blob(['image']);
    const download = vi.fn(() => Promise.resolve(blob));

    const [first, second] = await Promise.all([
      cache.load('https://cdn.test/a.png', download),
      cache.load('https://cdn.test/a.png', download),
    ]);
    const third = await cache.load('https://cdn.test/a.png', download);

    expect(download).toHaveBeenCalledTimes(1);
    expect(first).toBe(blob);
    expect(second).toBe(blob);
    expect(third).toBe(blob);
  });

  it('retries a URL whose download failed or returned nothing', async () => {
    const cache = assetFileUtils.createRemoteAssetBlobCache();
    const blob = new Blob(['image']);
    const download = vi
      .fn<() => Promise<Blob | undefined>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(blob);

    expect(await cache.load('https://cdn.test/a.png', download)).toBeUndefined();
    expect(await cache.load('https://cdn.test/a.png', download)).toBeUndefined();
    expect(await cache.load('https://cdn.test/a.png', download)).toBe(blob);
    expect(download).toHaveBeenCalledTimes(3);
  });

  it('evicts the least recently used URL past its capacity', async () => {
    const cache = assetFileUtils.createRemoteAssetBlobCache(2);
    const download = vi.fn((name: string) => Promise.resolve(new Blob([name])));
    const load = (name: string) => cache.load(`https://cdn.test/${name}`, () => download(name));

    await load('a');
    await load('b');
    await load('a');
    await load('c');
    await load('a');
    await load('b');

    expect(download.mock.calls.map(([name]) => name)).toEqual(['a', 'b', 'c', 'b']);
  });
});
