import { version } from '../../package.json';

// Timeout constants (in milliseconds)

// HTTP request timeout - 30 seconds
export const DEFAULT_REQUEST_TIMEOUT = 30000;

// Video processing timeout - 60 minutes (waiting for Bunny to encode)
export const DEFAULT_PROCESSING_TIMEOUT = 3600000;

// Per-video migration timeout - 90 minutes (allows for processing + buffer)
export const DEFAULT_MIGRATION_TIMEOUT = 5400000;

export const USER_AGENT = `vimeo2bunny/${version}`;
