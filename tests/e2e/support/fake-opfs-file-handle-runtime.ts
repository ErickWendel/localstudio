export const fakeOpfsFileHandleRuntime = {
  source() {
    return createFakeOpfsFileHandleClass.toString();
  },
};

// Serialized with toString() into an init script, so everything it uses must live inside it.
function createFakeOpfsFileHandleClass(fileKey: (path: string) => string) {
  // Files live in localStorage, which only holds strings. Text is stored as is (tests read
  // project JSON straight from localStorage). Bytes that are not valid UTF-8, such as images,
  // are stored as base64 behind this marker, so they read back intact with their MIME type.
  const binaryMarker = '\u0000localstudio-e2e-binary:';

  function encodeBase64(bytes: Uint8Array) {
    let binary = '';
    for (let index = 0; index < bytes.length; index += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    }
    return btoa(binary);
  }

  function decodeBase64(base64: string) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }

  function encodeStoredFile(chunks: BlobPart[], type: string) {
    const blob = new Blob(chunks);
    return blob.arrayBuffer().then((buffer) => {
      const bytes = new Uint8Array(buffer);
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        return `${binaryMarker}${type};${encodeBase64(bytes)}`;
      }
    });
  }

  function decodeStoredFile(value: string, name: string) {
    if (!value.startsWith(binaryMarker)) {
      return new File([value], name, { type: 'application/json' });
    }
    const encoded = value.slice(binaryMarker.length);
    const separator = encoded.indexOf(';');
    const bytes = decodeBase64(encoded.slice(separator + 1));
    return new File([bytes], name, { type: encoded.slice(0, separator) });
  }

  return class FakeFileHandle {
    readonly kind = 'file';

    constructor(
      readonly name: string,
      private readonly path: string,
    ) {}

    async getFile() {
      await Promise.resolve();
      const value = window.localStorage.getItem(fileKey(this.path));
      if (value === null) throw new DOMException('File not found.', 'NotFoundError');
      return decodeStoredFile(value, this.name);
    }

    async createWritable() {
      await Promise.resolve();
      const path = this.path;
      const chunks: BlobPart[] = [];
      let type = '';
      return {
        async write(value: BlobPart) {
          await Promise.resolve();
          if (value instanceof Blob && value.type) type = value.type;
          chunks.push(value);
        },
        async close() {
          window.localStorage.setItem(fileKey(path), await encodeStoredFile(chunks, type));
        },
      };
    }
  };
}
