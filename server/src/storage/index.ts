// Storage factory: pick the active provider from config. This is the seam where
// the Azure implementation will be added later (a new class + a case here) —
// its code is intentionally NOT present yet.
import { env } from '../config/env.ts';
import type { StorageProvider } from './StorageProvider.ts';
import { LocalStorageProvider } from './LocalStorageProvider.ts';

export function getStorageProvider(): StorageProvider {
  switch (env.storageDriver) {
    case 'local':
      return new LocalStorageProvider(env.localUploadDir);
    case 'azure':
      throw new Error('STORAGE_DRIVER=azure is not implemented yet (Phase: deploy)');
    default:
      throw new Error(`unknown STORAGE_DRIVER "${env.storageDriver}"`);
  }
}

export type { StorageProvider } from './StorageProvider.ts';
