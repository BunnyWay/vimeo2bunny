/**
 * Secure credential storage using system keychain
 * - macOS: Keychain
 * - Windows: Credential Vault
 * - Linux: libsecret (GNOME Keyring / KWallet)
 */

const SERVICE_NAME = 'vimeo2bunny';

// Credential account names
const VIMEO_TOKEN_ACCOUNT = 'vimeo-token';
const BUNNY_API_KEY_ACCOUNT = 'bunny-api-key';
const BUNNY_LIBRARY_ID_ACCOUNT = 'bunny-library-id';

// Keytar is loaded dynamically to handle environments without native module support
let keytar: typeof import('keytar') | null = null;
let keytarLoadAttempted = false;
let keytarLoadError: Error | null = null;

async function getKeytar(): Promise<typeof import('keytar') | null> {
  if (keytarLoadAttempted) {
    return keytar;
  }

  keytarLoadAttempted = true;

  try {
    // Dynamic import to handle missing native modules gracefully
    keytar = await import('keytar');
    return keytar;
  } catch (error) {
    keytarLoadError = error instanceof Error ? error : new Error('Unknown keytar load error');
    return null;
  }
}

/**
 * Check if keychain storage is available
 */
export async function isKeychainAvailable(): Promise<boolean> {
  const kt = await getKeytar();
  if (!kt) {
    return false;
  }

  try {
    // Test keychain access by getting a non-existent password
    await kt.getPassword(SERVICE_NAME, 'test-availability');
    return true;
  } catch {
    return false;
  }
}

/**
 * Get the keychain load error if any
 */
export function getKeychainError(): string | null {
  return keytarLoadError?.message || null;
}

// Vimeo token
export async function getVimeoTokenFromKeychain(): Promise<string | null> {
  const kt = await getKeytar();
  if (!kt) return null;

  try {
    return await kt.getPassword(SERVICE_NAME, VIMEO_TOKEN_ACCOUNT);
  } catch {
    return null;
  }
}

export async function setVimeoTokenInKeychain(token: string): Promise<boolean> {
  const kt = await getKeytar();
  if (!kt) return false;

  try {
    // Delete first to avoid duplicate keychain entries on macOS
    await kt.deletePassword(SERVICE_NAME, VIMEO_TOKEN_ACCOUNT).catch(() => {});
    await kt.setPassword(SERVICE_NAME, VIMEO_TOKEN_ACCOUNT, token);
    return true;
  } catch {
    return false;
  }
}

export async function deleteVimeoTokenFromKeychain(): Promise<boolean> {
  const kt = await getKeytar();
  if (!kt) return false;

  try {
    return await kt.deletePassword(SERVICE_NAME, VIMEO_TOKEN_ACCOUNT);
  } catch {
    return false;
  }
}

// Bunny API key
export async function getBunnyApiKeyFromKeychain(): Promise<string | null> {
  const kt = await getKeytar();
  if (!kt) return null;

  try {
    return await kt.getPassword(SERVICE_NAME, BUNNY_API_KEY_ACCOUNT);
  } catch {
    return null;
  }
}

export async function setBunnyApiKeyInKeychain(apiKey: string): Promise<boolean> {
  const kt = await getKeytar();
  if (!kt) return false;

  try {
    // Delete first to avoid duplicate keychain entries on macOS
    await kt.deletePassword(SERVICE_NAME, BUNNY_API_KEY_ACCOUNT).catch(() => {});
    await kt.setPassword(SERVICE_NAME, BUNNY_API_KEY_ACCOUNT, apiKey);
    return true;
  } catch {
    return false;
  }
}

export async function deleteBunnyApiKeyFromKeychain(): Promise<boolean> {
  const kt = await getKeytar();
  if (!kt) return false;

  try {
    return await kt.deletePassword(SERVICE_NAME, BUNNY_API_KEY_ACCOUNT);
  } catch {
    return false;
  }
}

// Bunny library ID
export async function getBunnyLibraryIdFromKeychain(): Promise<string | null> {
  const kt = await getKeytar();
  if (!kt) return null;

  try {
    return await kt.getPassword(SERVICE_NAME, BUNNY_LIBRARY_ID_ACCOUNT);
  } catch {
    return null;
  }
}

export async function setBunnyLibraryIdInKeychain(libraryId: string): Promise<boolean> {
  const kt = await getKeytar();
  if (!kt) return false;

  try {
    // Delete first to avoid duplicate keychain entries on macOS
    await kt.deletePassword(SERVICE_NAME, BUNNY_LIBRARY_ID_ACCOUNT).catch(() => {});
    await kt.setPassword(SERVICE_NAME, BUNNY_LIBRARY_ID_ACCOUNT, libraryId);
    return true;
  } catch {
    return false;
  }
}

export async function deleteBunnyLibraryIdFromKeychain(): Promise<boolean> {
  const kt = await getKeytar();
  if (!kt) return false;

  try {
    return await kt.deletePassword(SERVICE_NAME, BUNNY_LIBRARY_ID_ACCOUNT);
  } catch {
    return false;
  }
}

/**
 * Clear all credentials from keychain
 */
export async function clearAllKeychainCredentials(): Promise<void> {
  await deleteVimeoTokenFromKeychain();
  await deleteBunnyApiKeyFromKeychain();
  await deleteBunnyLibraryIdFromKeychain();
}
