import type {
  MirrorFile,
  MirrorDownloadProgress,
  MirrorProjectSummary,
  MirrorService,
  MirrorState,
  MirrorSyncProgress,
  ProjectRepository,
} from '../contracts/interfaces';
import type { ProjectDocument } from '../../domain/documents/model';
import type { BrowserKeyValueStorage } from '../browser/browserStorage';
import { browserStorage } from '../browser/browserStorage';
import { storageObjectUtils } from '../storage/storageObjectUtils';
import { minioObjectUtils } from './minioObjectUtils';
import type { MirrorFileCache, MirrorManifest } from './minioMirrorFiles';
import { minioMirrorFiles } from './minioMirrorFiles';
import { describeMinioHttpFailure } from './minioHttpFailure';
import { minioObjectUploader } from './minioObjectUploader';

export interface MinioMirrorConfig {
  endpoint: string;
  bucket: string;
  region: string;
  accessKey?: string;
  secretKey?: string;
  writerAccessKey?: string;
  writerSecretKey?: string;
  readerAccessKey?: string;
  readerSecretKey?: string;
  pathStyle: boolean;
  publicBaseUrl: string;
  prefix: string;
}

export interface MinioMirrorCredentials {
  accessKey: string;
  secretKey: string;
}

interface MinioMirrorServiceOptions {
  fetch?: typeof fetch;
  now?: () => Date;
  sleep?: (delayMs: number) => Promise<void>;
  storage?: BrowserKeyValueStorage;
}

const CONFIG_STORAGE_KEY = 'localstudio.minioMirror.config';

const DEFAULT_MINIO_MIRROR_CONFIG: MinioMirrorConfig = {
  accessKey: 'localstudio-writer',
  bucket: 'localstudio',
  endpoint: 'http://localhost:9000',
  pathStyle: true,
  publicBaseUrl: 'http://localhost:9000/localstudio',
  region: 'us-east-1',
  secretKey: 'localstudio-writer',
  writerAccessKey: 'localstudio-writer',
  writerSecretKey: 'localstudio-writer',
  readerAccessKey: 'localstudio-reader',
  readerSecretKey: 'localstudio-reader',
  prefix: 'mirrors',
};

const LOCAL_MINIO_SPLIT_CREDENTIALS = {
  accessKey: 'localstudio-writer',
  secretKey: 'localstudio-writer',
  writerAccessKey: 'localstudio-writer',
  writerSecretKey: 'localstudio-writer',
  readerAccessKey: 'localstudio-reader',
  readerSecretKey: 'localstudio-reader',
} as const;

const LEGACY_LOCAL_MINIO_CREDENTIALS = {
  accessKey: 'localstudio',
  secretKey: 'localstudio123',
} as const;

const DELETE_BATCH_SIZE = 25;
const MIRROR_DOWNLOAD_CONCURRENCY = 12;
const MIRROR_UPLOAD_CONCURRENCY = 3;

function getProjectMirrorKey(projectName: string) {
  return projectName.trim().replace(/[\\/]+/g, '-');
}

function getDefaultFetch() {
  if (typeof window !== 'undefined') return window.fetch.bind(window);
  return globalThis.fetch.bind(globalThis);
}

function defaultSleep(delayMs: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, delayMs);
  });
}

function getProjectRoot(config: MinioMirrorConfig, projectKey: string) {
  return storageObjectUtils.joinObjectKey(
    storageObjectUtils.normalizeObjectKeyPart(config.prefix),
    projectKey,
  );
}

function getProjectFileKey(config: MinioMirrorConfig, projectKey: string, path: string) {
  return storageObjectUtils.joinObjectKey(getProjectRoot(config, projectKey), path);
}

function isLegacyLocalMinioConfig(config: MinioMirrorConfig) {
  return (
    !config.writerAccessKey &&
    !config.writerSecretKey &&
    !config.readerAccessKey &&
    !config.readerSecretKey &&
    config.accessKey === LEGACY_LOCAL_MINIO_CREDENTIALS.accessKey &&
    config.secretKey === LEGACY_LOCAL_MINIO_CREDENTIALS.secretKey &&
    config.endpoint.replace(/\/+$/g, '') === DEFAULT_MINIO_MIRROR_CONFIG.endpoint &&
    config.bucket === DEFAULT_MINIO_MIRROR_CONFIG.bucket
  );
}

function normalizeMirrorConfig(config: MinioMirrorConfig): MinioMirrorConfig {
  if (isLegacyLocalMinioConfig(config)) {
    return {
      ...config,
      ...LOCAL_MINIO_SPLIT_CREDENTIALS,
    };
  }
  return config;
}

function getWriterCredentials(config: MinioMirrorConfig): MinioMirrorCredentials {
  return {
    accessKey: config.writerAccessKey || config.accessKey || '',
    secretKey: config.writerSecretKey || config.secretKey || '',
  };
}

function getReaderCredentials(config: MinioMirrorConfig): MinioMirrorCredentials {
  return {
    accessKey: config.readerAccessKey || config.writerAccessKey || config.accessKey || '',
    secretKey: config.readerSecretKey || config.writerSecretKey || config.secretKey || '',
  };
}

function parseObjectList(xml: string) {
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  return {
    keys: Array.from(document.querySelectorAll('Contents Key'))
      .map((node) => node.textContent ?? '')
      .filter(Boolean),
    nextContinuationToken:
      document.querySelector('NextContinuationToken')?.textContent?.trim() || undefined,
    truncated: document.querySelector('IsTruncated')?.textContent?.trim() === 'true',
  };
}

function getSyncedAtTime(project: MirrorProjectSummary) {
  const time = new Date(project.syncedAt).getTime();
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
}

function compareMirrorProjectsBySyncedAt(
  leftProject: MirrorProjectSummary,
  rightProject: MirrorProjectSummary,
) {
  const timeDifference = getSyncedAtTime(rightProject) - getSyncedAtTime(leftProject);
  if (timeDifference !== 0) return timeDifference;
  return leftProject.name.localeCompare(rightProject.name);
}

function chunkArray<T>(items: T[], size: number) {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  task: (item: T) => Promise<void>,
) {
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const item = items[nextIndex];
        nextIndex += 1;
        if (item) await task(item);
      }
    }),
  );
}

async function mapWithConcurrency<T, TResult>(
  items: T[],
  concurrency: number,
  task: (item: T, index: number) => Promise<TResult>,
) {
  const results = new Array<TResult>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const item = items[nextIndex];
        const index = nextIndex;
        nextIndex += 1;
        if (item) results[index] = await task(item, index);
      }
    }),
  );
  return results;
}

class MinioMirrorService implements MirrorService<MinioMirrorConfig> {
  private readonly requestFetch: typeof fetch;
  private readonly now: () => Date;
  private readonly sleep: (delayMs: number) => Promise<void>;
  private readonly storage: BrowserKeyValueStorage | undefined;
  private readonly fileCache: MirrorFileCache = {
    objectFiles: new Map(),
    versionFiles: new Map(),
  };

  constructor(options: MinioMirrorServiceOptions = {}) {
    this.requestFetch = options.fetch ?? getDefaultFetch();
    this.now = options.now ?? (() => new Date());
    this.sleep = options.sleep ?? defaultSleep;
    this.storage = options.storage ?? browserStorage.getBrowserLocalStorage();
  }

  loadConfig(): MinioMirrorConfig | null {
    const config = browserStorage.readStorageJson<MinioMirrorConfig>(this.storage, CONFIG_STORAGE_KEY);
    return config ? normalizeMirrorConfig(config) : null;
  }

  saveConfig(config: MinioMirrorConfig): void {
    browserStorage.writeStorageJson(this.storage, CONFIG_STORAGE_KEY, config);
  }

  clearConfig(): void {
    this.storage?.removeItem?.(CONFIG_STORAGE_KEY);
  }

  async syncProject(
    project: ProjectDocument,
    repository: ProjectRepository,
    config: MinioMirrorConfig,
    options?: { onProgress?: (progress: MirrorSyncProgress) => void },
  ): Promise<MirrorState> {
    const files = await minioMirrorFiles.createMirrorFiles(project, repository, config, {
      fetch: this.requestFetch,
      now: this.now,
      cache: this.fileCache,
    });
    const projectKey = getProjectMirrorKey(project.name);
    const remoteManifest = await this.loadRemoteManifest(projectKey, config);
    const manifestFile = files.find((file) => file.path === minioMirrorFiles.MIRROR_MANIFEST_FILE_NAME);
    const contentFiles = files.filter((file) => file.path !== minioMirrorFiles.MIRROR_MANIFEST_FILE_NAME);
    const changedContentFiles = contentFiles.filter(
      (file) => remoteManifest?.files[file.path]?.checksum !== file.checksum,
    );
    const filesToUpload = [
      ...changedContentFiles,
      ...(manifestFile && (changedContentFiles.length > 0 || !remoteManifest) ? [manifestFile] : []),
    ];
    const totalBytes = Math.max(filesToUpload.reduce((total, file) => total + file.blob.size, 0), 1);
    let completedBytes = 0;
    const uploadedBytesByPath = new Map<string, number>();

    const reportFileProgress = (file: MirrorFile, uploadedBytes: number, label: string) => {
      const previousUploadedBytes = uploadedBytesByPath.get(file.path) ?? 0;
      const nextUploadedBytes = Math.min(file.blob.size, Math.max(previousUploadedBytes, uploadedBytes));
      completedBytes += nextUploadedBytes - previousUploadedBytes;
      uploadedBytesByPath.set(file.path, nextUploadedBytes);
      options?.onProgress?.({ current: completedBytes, label, total: totalBytes });
    };

    options?.onProgress?.({
      current: completedBytes,
      label: filesToUpload.length > 0 ? `Mirroring ${filesToUpload.length} changed files` : 'Mirror is up to date',
      total: totalBytes,
    });

    const syncFile = async (file: MirrorFile) => {
      options?.onProgress?.({
        current: completedBytes,
        label: `Mirroring ${file.path}`,
        total: totalBytes,
      });
      await this.putObject(
        getProjectFileKey(config, projectKey, file.path),
        file.blob,
        config,
        (uploadedBytes) => reportFileProgress(file, uploadedBytes, `Mirroring ${file.path}`),
      );
      reportFileProgress(file, file.blob.size, `Mirrored ${file.path}`);
    };

    await runWithConcurrency(changedContentFiles, MIRROR_UPLOAD_CONCURRENCY, syncFile);

    if (manifestFile && filesToUpload.includes(manifestFile)) {
      await syncFile(manifestFile);
    }

    return {
      enabled: true,
      status: 'synced',
      lastSyncedAt: this.now().toISOString(),
    };
  }

  async listProjects(config: MinioMirrorConfig): Promise<MirrorProjectSummary[]> {
    const manifestKeys: string[] = [];
    const prefix = storageObjectUtils.normalizeObjectKeyPart(config.prefix);
    let continuationToken: string | undefined;
    do {
      const url = minioObjectUtils.createObjectUrl(config, '', {
        ...(continuationToken ? { 'continuation-token': continuationToken } : {}),
        'list-type': '2',
        'max-keys': '1000',
        prefix: prefix ? `${prefix}/` : '',
      });
      const response = await this.signedFetch(url, 'GET', config, getReaderCredentials(config));
      if (!response.ok) {
        const fallback =
          response.status === 403
            ? 'Reader credentials cannot list the bucket or prefix (403). Grant read-only ListBucket on the bucket for Test/Import Remote, and GetObject on mirrored objects for public deck loading. Also verify the reader secret and region.'
            : `Could not list MinIO mirrors (${response.status}).`;
        throw new Error(await describeMinioHttpFailure(response, fallback));
      }

      const objectList = parseObjectList(await response.text());
      manifestKeys.push(
        ...objectList.keys.filter((key) =>
          key.endsWith(`/${minioMirrorFiles.MIRROR_MANIFEST_FILE_NAME}`),
        ),
      );
      continuationToken = objectList.truncated ? objectList.nextContinuationToken : undefined;
    } while (continuationToken);

    const manifests = await mapWithConcurrency(
      manifestKeys,
      MIRROR_DOWNLOAD_CONCURRENCY,
      async (key) => {
        const response = await this.signedFetch(
          minioObjectUtils.createObjectUrl(config, key),
          'GET',
          config,
          getReaderCredentials(config),
        );
        if (!response.ok) return undefined;
        const manifest = (await response.json()) as MirrorManifest;
        const keyParts = key.split('/');
        return {
          id: keyParts.at(-2) ?? manifest.projectName,
          name: manifest.projectName,
          syncedAt: manifest.syncedAt,
        };
      },
    );
    return manifests
      .filter((item): item is MirrorProjectSummary => Boolean(item))
      .sort(compareMirrorProjectsBySyncedAt);
  }

  async downloadProject(
    projectKey: string,
    config: MinioMirrorConfig,
    options?: { onProgress?: (progress: MirrorDownloadProgress) => void },
  ): Promise<MirrorFile[]> {
    const manifestResponse = await this.signedFetch(
      minioObjectUtils.createObjectUrl(
        config,
        getProjectFileKey(config, projectKey, minioMirrorFiles.MIRROR_MANIFEST_FILE_NAME),
      ),
      'GET',
      config,
      getReaderCredentials(config),
    );
    if (!manifestResponse.ok) {
      throw new Error(
        await describeMinioHttpFailure(
          manifestResponse,
          `Could not download MinIO mirror manifest (${manifestResponse.status}).`,
        ),
      );
    }
    const manifest = (await manifestResponse.json()) as MirrorManifest;
    const manifestFiles = Object.entries(manifest.files).map(([path, file]) => ({
      ...file,
      path: file.path || path,
    }));
    const totalFiles = manifestFiles.length;
    const totalBytes = manifestFiles.reduce(
      (total, file) => total + Math.max(0, file.size || 0),
      0,
    );
    let completedBytes = 0;
    let downloadedFiles = 0;

    const reportProgress = (currentFile?: string) => {
      options?.onProgress?.({
        currentFile,
        downloadedBytes: Math.min(totalBytes || completedBytes, completedBytes),
        downloadedFiles,
        totalBytes,
        totalFiles,
      });
    };

    reportProgress();
    const files = await mapWithConcurrency(
      manifestFiles,
      MIRROR_DOWNLOAD_CONCURRENCY,
      async (file) => {
        const response = await this.signedFetch(
          minioObjectUtils.createObjectUrl(config, getProjectFileKey(config, projectKey, file.path)),
          'GET',
          config,
          getReaderCredentials(config),
        );
        if (!response.ok) {
          throw new Error(
            await describeMinioHttpFailure(
              response,
              `Could not download mirrored file ${file.path} (${response.status}).`,
            ),
          );
        }
        const expectedBytes = Math.max(0, file.size || 0);
        const blob = await response.blob();
        completedBytes += expectedBytes || blob.size;
        downloadedFiles += 1;
        reportProgress(file.path);
        return { path: file.path, blob };
      },
    );
    files.push({
      path: minioMirrorFiles.MIRROR_MANIFEST_FILE_NAME,
      blob: storageObjectUtils.jsonBlob(manifest),
    });
    return files;
  }

  async deleteProject(projectKey: string, config: MinioMirrorConfig): Promise<void> {
    const projectPrefix = `${getProjectRoot(config, projectKey)}/`;
    let continuationToken: string | undefined;
    do {
      const url = minioObjectUtils.createObjectUrl(config, '', {
        ...(continuationToken ? { 'continuation-token': continuationToken } : {}),
        'list-type': '2',
        'max-keys': '1000',
        prefix: projectPrefix,
      });
      const listResponse = await this.signedFetch(url, 'GET', config, getWriterCredentials(config));
      if (!listResponse.ok) {
        throw new Error(
          await describeMinioHttpFailure(
            listResponse,
            `Could not list MinIO mirror objects (${listResponse.status}).`,
          ),
        );
      }

      const objectList = parseObjectList(await listResponse.text());
      for (const batch of chunkArray(objectList.keys, DELETE_BATCH_SIZE)) {
        await Promise.all(
          batch.map(async (key) => {
            const response = await this.signedFetch(
              minioObjectUtils.createObjectUrl(config, key),
              'DELETE',
              config,
              getWriterCredentials(config),
            );
            if (!response.ok) {
              throw new Error(
                await describeMinioHttpFailure(
                  response,
                  `Could not delete mirrored object ${key} (${response.status}).`,
                ),
              );
            }
          }),
        );
      }
      continuationToken = objectList.truncated ? objectList.nextContinuationToken : undefined;
    } while (continuationToken);
  }

  getPublicObjectUrl(key: string, config: MinioMirrorConfig): string {
    return minioObjectUtils.createPublicObjectUrl(config, key);
  }

  async uploadPublicObject(key: string, blob: Blob, config: MinioMirrorConfig): Promise<void> {
    await this.putObject(key, blob, config);
  }

  private async loadRemoteManifest(projectKey: string, config: MinioMirrorConfig) {
    const response = await this.signedFetch(
      minioObjectUtils.createObjectUrl(
        config,
        getProjectFileKey(config, projectKey, minioMirrorFiles.MIRROR_MANIFEST_FILE_NAME),
      ),
      'GET',
      config,
      getWriterCredentials(config),
    );
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(
        await describeMinioHttpFailure(
          response,
          `Could not read MinIO mirror manifest (${response.status}).`,
        ),
      );
    }
    return (await response.json()) as MirrorManifest;
  }

  private async putObject(
    key: string,
    blob: Blob,
    config: MinioMirrorConfig,
    onUploadedBytes?: (uploadedBytes: number) => void,
  ) {
    await minioObjectUploader.upload({
      blob,
      createUrl: (query) => minioObjectUtils.createObjectUrl(config, key, query),
      key,
      ...(onUploadedBytes ? { onUploadedBytes } : {}),
      request: (url, method, body, contentType) =>
        this.signedFetch(
          url,
          method,
          config,
          getWriterCredentials(config),
          body,
          contentType,
        ),
      sleep: this.sleep,
    });
  }

  private async signedFetch(
    url: URL,
    method: string,
    config: MinioMirrorConfig,
    credentials: MinioMirrorCredentials,
    body?: Blob,
    contentType?: string,
  ) {
    const init: RequestInit = {
      headers: await minioObjectUtils.createSignedHeaders(
        config,
        method,
        url,
        credentials,
        contentType,
      ),
      method,
      // Manifests are rewritten in place; a heuristically cached copy would make
      // the diff (and remote imports) work from stale checksums.
      cache: 'no-store',
    };
    if (body) init.body = body;
    return this.requestFetch(url, init);
  }
}

export const minioMirrorService = {
  createMirrorFiles: minioMirrorFiles.createMirrorFiles,
  DEFAULT_MINIO_MIRROR_CONFIG,
  MinioMirrorService,
};
