// Local-disk implementation of StorageProvider. Active driver for local dev;
// writes to a (gitignored) uploads directory. Nothing outside this file should
// know that storage is backed by the filesystem.
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { ObjectMetadata, SavedObject, StorageProvider } from './StorageProvider.ts';

export class LocalStorageProvider implements StorageProvider {
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = baseDir;
  }

  private resolve(key: string): string {
    // Keys are opaque uuids (+ extension); guard against traversal anyway.
    const full = path.resolve(this.baseDir, key);
    if (!full.startsWith(path.resolve(this.baseDir) + path.sep)) {
      throw new Error('invalid storage key');
    }
    return full;
  }

  async save(file: Buffer, metadata: ObjectMetadata): Promise<SavedObject> {
    await fs.mkdir(this.baseDir, { recursive: true });
    const ext = path.extname(metadata.filename).slice(0, 16); // keep a friendly suffix
    const key = `${randomUUID()}${ext}`;
    await fs.writeFile(this.resolve(key), file);
    return { key };
  }

  async get(key: string): Promise<Buffer> {
    return fs.readFile(this.resolve(key));
  }

  getUrl(key: string): string {
    // Local path the app can read; clients fetch via GET /api/documents/:id.
    return `file://${this.resolve(key)}`;
  }

  async delete(key: string): Promise<void> {
    await fs.rm(this.resolve(key), { force: true });
  }

  async exists(key: string): Promise<boolean> {
    try {
      await fs.access(this.resolve(key));
      return true;
    } catch {
      return false;
    }
  }
}
