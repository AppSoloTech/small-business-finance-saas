// The single seam all document storage goes through. Application and API code
// depend ONLY on this interface — never on the filesystem or an Azure SDK
// directly — so switching to Azure later is one new implementation + a config
// change, not a refactor. Keys are opaque strings; callers must not assume they
// are filesystem paths.

export interface ObjectMetadata {
  filename: string;
  mimetype: string;
}

export interface SavedObject {
  key: string;
}

export interface StorageProvider {
  // Store bytes, return an opaque storage key.
  save(file: Buffer, metadata: ObjectMetadata): Promise<SavedObject>;
  // Retrieve the bytes for a key.
  get(key: string): Promise<Buffer>;
  // A URL/path a client could use to fetch the object.
  getUrl(key: string): string;
  // Remove an object by key (idempotent: missing key is not an error).
  delete(key: string): Promise<void>;
  // Whether an object exists for the key.
  exists(key: string): Promise<boolean>;
}
