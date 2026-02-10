import Conf from 'conf';
import * as fs from 'fs';
import * as path from 'path';
import { AppConfig, MigrationState } from '../types';
import { validateMigrationState, getMigrationStateErrors } from './schemas';
import {
  isKeychainAvailable,
  getVimeoTokenFromKeychain,
  setVimeoTokenInKeychain,
  getBunnyApiKeyFromKeychain,
  setBunnyApiKeyInKeychain,
  getBunnyLibraryIdFromKeychain,
  setBunnyLibraryIdInKeychain,
  clearAllKeychainCredentials,
} from './keychain';

// Conf is used as fallback when keychain is not available
// and for tracking migration status
const config = new Conf<AppConfig & { migratedToKeychain?: boolean }>({
  projectName: 'vimeo2bunny',
  schema: {
    vimeo: {
      type: 'object',
      properties: {
        accessToken: { type: 'string' },
      },
    },
    bunny: {
      type: 'object',
      properties: {
        libraryApiKey: { type: 'string' },
        libraryId: { type: 'string' },
      },
    },
    migratedToKeychain: {
      type: 'boolean',
    },
  },
});

// Cache for keychain availability (checked once per session)
let keychainAvailable: boolean | null = null;

async function checkKeychainAvailable(): Promise<boolean> {
  if (keychainAvailable === null) {
    keychainAvailable = await isKeychainAvailable();
  }
  return keychainAvailable;
}

/**
 * Migrate credentials from plaintext conf storage to secure keychain
 * This runs automatically on first access after upgrade
 */
async function migrateToKeychain(): Promise<void> {
  // Already migrated
  if (config.get('migratedToKeychain')) {
    return;
  }

  const keychainOk = await checkKeychainAvailable();
  if (!keychainOk) {
    return; // Can't migrate if keychain isn't available
  }

  // Migrate Vimeo token
  const vimeoToken = config.get('vimeo')?.accessToken;
  if (vimeoToken) {
    const success = await setVimeoTokenInKeychain(vimeoToken);
    if (success) {
      // Clear from plaintext config
      config.set('vimeo', {});
    }
  }

  // Migrate Bunny credentials
  const bunnyApiKey = config.get('bunny')?.libraryApiKey;
  const bunnyLibraryId = config.get('bunny')?.libraryId;

  if (bunnyApiKey) {
    const success = await setBunnyApiKeyInKeychain(bunnyApiKey);
    if (success) {
      // Clear API key from plaintext, keep library ID for now
      config.set('bunny', { libraryId: bunnyLibraryId });
    }
  }

  if (bunnyLibraryId) {
    await setBunnyLibraryIdInKeychain(bunnyLibraryId);
    // Library ID is less sensitive, can stay in conf as fallback
  }

  config.set('migratedToKeychain', true);
}

// Run migration check on module load (non-blocking)
migrateToKeychain().catch(() => {
  // Silently ignore migration errors
});

export function getConfig(): Partial<AppConfig> {
  return {
    vimeo: config.get('vimeo'),
    bunny: config.get('bunny'),
  };
}

export async function setVimeoConfigAsync(accessToken: string): Promise<void> {
  const keychainOk = await checkKeychainAvailable();

  if (keychainOk) {
    const success = await setVimeoTokenInKeychain(accessToken);
    if (success) {
      // Clear any old plaintext storage
      config.set('vimeo', {});
      return;
    }
  }

  // Fallback to conf storage
  config.set('vimeo', { accessToken });
}

// Synchronous version for backward compatibility
export function setVimeoConfig(accessToken: string): void {
  // Use async version internally, but don't wait
  setVimeoConfigAsync(accessToken).catch(() => {
    // Fallback to sync conf storage
    config.set('vimeo', { accessToken });
  });
}

export async function setBunnyConfigAsync(libraryApiKey: string, libraryId: string): Promise<void> {
  const keychainOk = await checkKeychainAvailable();

  if (keychainOk) {
    // Always clear old plaintext config first to avoid stale data
    config.set('bunny', {});
    
    const apiKeySuccess = await setBunnyApiKeyInKeychain(libraryApiKey);
    const libraryIdSuccess = await setBunnyLibraryIdInKeychain(libraryId);

    if (apiKeySuccess && libraryIdSuccess) {
      // Both saved successfully to keychain
      return;
    }

    // Partial failure: restore to plaintext for failed items
    if (!apiKeySuccess || !libraryIdSuccess) {
      config.set('bunny', {
        libraryApiKey: apiKeySuccess ? undefined : libraryApiKey,
        libraryId: libraryIdSuccess ? undefined : libraryId,
      });
      return;
    }
  }

  // Fallback to conf storage (keychain not available)
  config.set('bunny', { libraryApiKey, libraryId });
}

// Synchronous version for backward compatibility
export function setBunnyConfig(libraryApiKey: string, libraryId: string): void {
  setBunnyConfigAsync(libraryApiKey, libraryId).catch(() => {
    config.set('bunny', { libraryApiKey, libraryId });
  });
}

export async function setBunnyLibraryIdAsync(libraryId: string): Promise<void> {
  const keychainOk = await checkKeychainAvailable();

  if (keychainOk) {
    const success = await setBunnyLibraryIdInKeychain(libraryId);
    if (success) {
      return;
    }
  }

  // Fallback
  const current = config.get('bunny') || {};
  config.set('bunny', { ...current, libraryId });
}

export function setBunnyLibraryId(libraryId: string): void {
  setBunnyLibraryIdAsync(libraryId).catch(() => {
    const current = config.get('bunny') || {};
    config.set('bunny', { ...current, libraryId });
  });
}

export async function getVimeoTokenAsync(): Promise<string | undefined> {
  // Priority: Environment variable > Keychain > Conf
  if (process.env.VIMEO_ACCESS_TOKEN) {
    return process.env.VIMEO_ACCESS_TOKEN;
  }

  const keychainOk = await checkKeychainAvailable();
  if (keychainOk) {
    const token = await getVimeoTokenFromKeychain();
    if (token) {
      return token;
    }
  }

  return config.get('vimeo')?.accessToken;
}

// Synchronous version - may not get keychain value on first call
export function getVimeoToken(): string | undefined {
  if (process.env.VIMEO_ACCESS_TOKEN) {
    return process.env.VIMEO_ACCESS_TOKEN;
  }
  return config.get('vimeo')?.accessToken;
}

export async function getBunnyLibraryApiKeyAsync(): Promise<string | undefined> {
  if (process.env.BUNNY_LIBRARY_API_KEY) {
    return process.env.BUNNY_LIBRARY_API_KEY;
  }

  const keychainOk = await checkKeychainAvailable();
  if (keychainOk) {
    const apiKey = await getBunnyApiKeyFromKeychain();
    if (apiKey) {
      return apiKey;
    }
  }

  return config.get('bunny')?.libraryApiKey;
}

export function getBunnyLibraryApiKey(): string | undefined {
  if (process.env.BUNNY_LIBRARY_API_KEY) {
    return process.env.BUNNY_LIBRARY_API_KEY;
  }
  return config.get('bunny')?.libraryApiKey;
}

export async function getBunnyLibraryIdAsync(): Promise<string | undefined> {
  if (process.env.BUNNY_LIBRARY_ID) {
    return process.env.BUNNY_LIBRARY_ID;
  }

  const keychainOk = await checkKeychainAvailable();
  if (keychainOk) {
    const libraryId = await getBunnyLibraryIdFromKeychain();
    if (libraryId) {
      return libraryId;
    }
  }

  return config.get('bunny')?.libraryId;
}

export function getBunnyLibraryId(): string | undefined {
  if (process.env.BUNNY_LIBRARY_ID) {
    return process.env.BUNNY_LIBRARY_ID;
  }
  return config.get('bunny')?.libraryId;
}

export async function clearConfigAsync(): Promise<void> {
  const keychainOk = await checkKeychainAvailable();
  if (keychainOk) {
    await clearAllKeychainCredentials();
  }
  config.clear();
}

export function clearConfig(): void {
  clearConfigAsync().catch(() => {
    // Best effort
  });
  config.clear();
}

export function getConfigPath(): string {
  return config.path;
}

export async function isUsingKeychain(): Promise<boolean> {
  return checkKeychainAvailable();
}

// Migration state management
const MIGRATION_STATE_DIR = path.join(
  process.env.HOME || process.env.USERPROFILE || '.',
  '.vimeo2bunny'
);
const MIGRATION_STATE_FILE = path.join(MIGRATION_STATE_DIR, 'migration-state.json');

// File permission constants (owner read/write only)
const SECURE_DIR_MODE = 0o700;
const SECURE_FILE_MODE = 0o600;

export function ensureStateDir(): void {
  if (!fs.existsSync(MIGRATION_STATE_DIR)) {
    fs.mkdirSync(MIGRATION_STATE_DIR, { recursive: true, mode: SECURE_DIR_MODE });
  } else {
    // Ensure existing directory has correct permissions
    try {
      fs.chmodSync(MIGRATION_STATE_DIR, SECURE_DIR_MODE);
    } catch {
      // Ignore errors on systems that don't support chmod (e.g., Windows)
    }
  }
}

export function saveMigrationState(state: MigrationState): void {
  ensureStateDir();
  state.updatedAt = new Date().toISOString();
  fs.writeFileSync(MIGRATION_STATE_FILE, JSON.stringify(state, null, 2), { mode: SECURE_FILE_MODE });

  // Ensure file permissions are correct (in case file already existed)
  try {
    fs.chmodSync(MIGRATION_STATE_FILE, SECURE_FILE_MODE);
  } catch {
    // Ignore errors on systems that don't support chmod
  }
}

export function loadMigrationState(): MigrationState | null {
  if (!fs.existsSync(MIGRATION_STATE_FILE)) {
    return null;
  }
  try {
    const data = fs.readFileSync(MIGRATION_STATE_FILE, 'utf-8');
    const parsed = JSON.parse(data);

    // Validate state against schema to prevent corrupted data issues
    const validated = validateMigrationState(parsed);
    if (!validated) {
      const errors = getMigrationStateErrors(parsed);
      console.error('Migration state file is corrupted:', errors.slice(0, 3).join(', '));
      console.error('You may need to delete the state file and start fresh.');
      return null;
    }

    return validated as MigrationState;
  } catch {
    return null;
  }
}

export function clearMigrationState(): void {
  if (fs.existsSync(MIGRATION_STATE_FILE)) {
    fs.unlinkSync(MIGRATION_STATE_FILE);
  }
}

export function createNewMigrationState(bunnyLibraryId: string): MigrationState {
  return {
    id: `migration-${Date.now()}`,
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    bunnyLibraryId,
    folderMappings: [],
    videoMigrations: [],
    status: 'in_progress',
  };
}
