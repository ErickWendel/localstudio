function getAssetFileExtension(mimeType: string) {
  if (mimeType.startsWith('audio/ogg')) return 'ogg';
  if (mimeType.startsWith('audio/mp4')) return 'm4a';
  if (mimeType.startsWith('audio/mpeg')) return 'mp3';
  if (mimeType.startsWith('audio/wav')) return 'wav';
  if (mimeType.startsWith('audio/webm')) return 'webm';
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/gif') return 'gif';
  if (mimeType === 'image/webp') return 'webp';
  if (mimeType === 'video/mp4') return 'mp4';
  if (mimeType === 'video/webm') return 'webm';
  if (mimeType === 'video/quicktime') return 'mov';
  return 'png';
}

function isDataUrl(value: string | undefined): value is string {
  return Boolean(value?.startsWith('data:'));
}

function isBlobUrl(value: string | undefined): value is string {
  return Boolean(value?.startsWith('blob:'));
}

function isSafeRemoteUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function dataUrlToBlob(dataUrl: string) {
  const [metadata, base64 = ''] = dataUrl.split(',');
  const mimeType = metadata?.match(/^data:(.*?);base64$/)?.[1] ?? 'application/octet-stream';
  const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
  return new Blob([bytes], { type: mimeType });
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
        return;
      }
      reject(new Error('Asset could not be read as a data URL.'));
    });
    reader.addEventListener('error', () => {
      reject(reader.error ?? new Error('Asset could not be read.'));
    });
    reader.readAsDataURL(blob);
  });
}

function isReadableObjectUrl(value: string | undefined): value is string {
  return isDataUrl(value) || isBlobUrl(value);
}

const REMOTE_ASSET_FETCH_TIMEOUT_MS = 8_000;

function getDefaultFetch() {
  return globalThis.fetch.bind(globalThis);
}

function remoteFetchSignal() {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(REMOTE_ASSET_FETCH_TIMEOUT_MS)
    : undefined;
}

async function objectUrlToBlob(objectUrl: string, requestFetch: typeof fetch = getDefaultFetch()) {
  if (isDataUrl(objectUrl)) return dataUrlToBlob(objectUrl);
  const signal = remoteFetchSignal();
  const response = await requestFetch(objectUrl, signal ? { signal } : undefined);
  if (response.ok === false) {
    throw new Error(`Could not read asset (${response.status}).`);
  }
  return response.blob();
}

function objectUrlToBlobIfReadable(
  objectUrl: string | undefined,
  requestFetch: typeof fetch | undefined,
) {
  if (!objectUrl) return Promise.resolve(undefined);
  if (isDataUrl(objectUrl)) return Promise.resolve(dataUrlToBlob(objectUrl));
  if (!isBlobUrl(objectUrl) || !requestFetch) return Promise.resolve(undefined);
  return requestFetch(objectUrl).then((response) => response.blob());
}

const REMOTE_ASSET_CACHE_MAX_ENTRIES = 256;

/**
 * Remembers downloaded remote asset bytes by URL. The saved project is re-read
 * (and re-hydrated) before every mirror sync, so without this each edit would
 * download every still-remote image again. Failed downloads are not cached.
 */
export interface RemoteAssetBlobCache {
  load(
    objectUrl: string,
    download: () => Promise<Blob | undefined>,
  ): Promise<Blob | undefined>;
}

function createRemoteAssetBlobCache(
  maxEntries = REMOTE_ASSET_CACHE_MAX_ENTRIES,
): RemoteAssetBlobCache {
  const entries = new Map<string, Promise<Blob | undefined>>();
  return {
    load(objectUrl, download) {
      const cached = entries.get(objectUrl);
      if (cached) {
        entries.delete(objectUrl);
        entries.set(objectUrl, cached);
        return cached;
      }
      const pending = download().then(
        (blob) => {
          if (!blob) entries.delete(objectUrl);
          return blob;
        },
        () => {
          entries.delete(objectUrl);
          return undefined;
        },
      );
      entries.set(objectUrl, pending);
      while (entries.size > maxEntries) {
        const oldestUrl = entries.keys().next().value;
        if (oldestUrl === undefined) break;
        entries.delete(oldestUrl);
      }
      return pending;
    },
  };
}

async function downloadRemoteAssetBlob(
  objectUrl: string,
  mimeType: string,
  requestFetch: typeof fetch,
) {
  const signal = remoteFetchSignal();
  const response = await requestFetch(objectUrl, signal ? { signal } : undefined);
  if (!response.ok) return undefined;
  const blob = await response.blob();
  return blob.type ? blob : new Blob([blob], { type: mimeType });
}

async function remoteObjectUrlToLocalObjectUrl(
  objectUrl: string | undefined,
  mimeType: string,
  requestFetch: typeof fetch | undefined,
  cache?: RemoteAssetBlobCache,
) {
  if (!isSafeRemoteUrl(objectUrl) || !requestFetch) return undefined;
  try {
    const download = () => downloadRemoteAssetBlob(objectUrl, mimeType, requestFetch);
    const blob = cache ? await cache.load(objectUrl, download) : await download();
    // Mint a fresh URL per hydration: callers revoke the URLs of snapshots they release.
    return blob ? URL.createObjectURL(blob) : undefined;
  } catch {
    return undefined;
  }
}

export const assetFileUtils = {
  getAssetFileExtension,
  isDataUrl,
  isBlobUrl,
  isSafeRemoteUrl,
  dataUrlToBlob,
  blobToDataUrl,
  isReadableObjectUrl,
  objectUrlToBlob,
  objectUrlToBlobIfReadable,
  remoteObjectUrlToLocalObjectUrl,
  createRemoteAssetBlobCache,
};
