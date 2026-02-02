/**
 * Security utilities for input validation and sanitization
 */

// Allowed URL hosts for video downloads (Vimeo CDN domains)
const ALLOWED_VIDEO_HOSTS = [
  'vimeo.com',
  'vimeocdn.com',
  'vod-progressive.akamaized.net',
  'vod-adaptive-ak.vimeocdn.com',
  'player.vimeo.com',
  'f.vimeocdn.com',
  'i.vimeocdn.com',
];

/**
 * Validates that a URL is safe to use for video fetching
 * - Must be HTTPS
 * - Must be from an allowed domain
 */
export function validateVideoUrl(url: string): { valid: boolean; error?: string } {
  try {
    const parsed = new URL(url);

    // Must be HTTPS
    if (parsed.protocol !== 'https:') {
      return { valid: false, error: 'URL must use HTTPS protocol' };
    }

    // Check if host is from Vimeo CDN
    const host = parsed.hostname.toLowerCase();
    const isAllowed = ALLOWED_VIDEO_HOSTS.some(
      (allowed) => host === allowed || host.endsWith('.' + allowed)
    );

    if (!isAllowed) {
      return { valid: false, error: `URL host '${host}' is not from a trusted Vimeo CDN` };
    }

    return { valid: true };
  } catch {
    return { valid: false, error: 'Invalid URL format' };
  }
}

/**
 * Validates that a Vimeo ID matches expected format (numeric)
 */
export function validateVimeoId(id: string): boolean {
  return /^\d+$/.test(id);
}

/**
 * Validates that a Bunny GUID matches expected format (alphanumeric with hyphens)
 */
export function validateBunnyGuid(id: string): boolean {
  // Bunny GUIDs are typically UUID-like: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
  // But can also be simple alphanumeric strings
  return /^[a-zA-Z0-9-]+$/.test(id) && id.length >= 1 && id.length <= 64;
}

/**
 * Sanitizes a string for safe display/storage
 * - Removes ANSI escape codes
 * - Truncates to max length
 * - Removes control characters
 */
export function sanitizeString(str: string, maxLength: number = 1000): string {
  if (!str) return '';

  // Remove ANSI escape codes (terminal injection prevention)
  let sanitized = stripAnsi(str);

  // Remove control characters except newlines and tabs
  sanitized = sanitized.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');

  // Truncate to max length
  if (sanitized.length > maxLength) {
    sanitized = sanitized.substring(0, maxLength);
  }

  return sanitized;
}

/**
 * Strips ANSI escape codes from a string
 */
export function stripAnsi(str: string): string {
  // ANSI escape code pattern: ESC[ followed by parameter bytes, intermediate bytes, and final byte
  // Also handles OSC sequences and other control sequences
  const ansiPattern = [
    '[\\u001B\\u009B][[\\]()#;?]*(?:(?:(?:(?:;[-a-zA-Z\\d\\/#&.:=?%@~_]+)*|[a-zA-Z\\d]+(?:;[-a-zA-Z\\d\\/#&.:=?%@~_]*)*)?\\u0007)',
    '(?:(?:\\d{1,4}(?:;\\d{0,4})*)?[\\dA-PR-TZcf-nq-uy=><~]))',
  ].join('|');

  return str.replace(new RegExp(ansiPattern, 'g'), '');
}

/**
 * Sanitizes video metadata before sending to Bunny API
 */
export function sanitizeMetadata(metadata: {
  description?: string;
  tags?: string[];
}): { description?: string; tags?: string[] } {
  const result: { description?: string; tags?: string[] } = {};

  if (metadata.description) {
    // Sanitize and truncate description (Bunny limit is ~10000 chars)
    result.description = sanitizeString(metadata.description, 10000);
  }

  if (metadata.tags && metadata.tags.length > 0) {
    // Sanitize each tag and limit total count
    result.tags = metadata.tags
      .slice(0, 50) // Max 50 tags
      .map((tag) => sanitizeString(tag, 100)) // Max 100 chars per tag
      .filter((tag) => tag.length > 0);
  }

  return result;
}

/**
 * Creates a safe error message for user display
 * Filters out sensitive API details
 */
export function safeErrorMessage(error: unknown, context: string): string {
  if (error instanceof Error) {
    const message = error.message;

    // Filter out potentially sensitive patterns
    const sensitivePatterns = [
      /api[_-]?key[=:]\s*\S+/gi,
      /access[_-]?token[=:]\s*\S+/gi,
      /bearer\s+\S+/gi,
      /authorization[=:]\s*\S+/gi,
      /password[=:]\s*\S+/gi,
      /secret[=:]\s*\S+/gi,
    ];

    let safeMessage = message;
    for (const pattern of sensitivePatterns) {
      safeMessage = safeMessage.replace(pattern, '[REDACTED]');
    }

    // Don't expose internal paths or stack traces
    if (safeMessage.includes('at ') || safeMessage.includes('/node_modules/')) {
      return `${context}: An internal error occurred`;
    }

    return `${context}: ${safeMessage}`;
  }

  return `${context}: An unknown error occurred`;
}
