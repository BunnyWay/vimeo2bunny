import { z } from 'zod';

/**
 * Zod schemas for runtime validation of loaded data
 */

// Video migration status enum
const videoMigrationStatusSchema = z.enum([
  'pending',
  'fetching',
  'processing',
  'completed',
  'failed',
]);

// Migration state status enum
const migrationStateStatusSchema = z.enum([
  'in_progress',
  'completed',
  'failed',
  'paused',
]);

// Folder mapping schema
const folderMappingSchema = z.object({
  vimeoFolderId: z.string(),
  vimeoFolderName: z.string(),
  bunnyCollectionId: z.string(),
  bunnyCollectionName: z.string(),
});

// Video migration schema
const videoMigrationSchema = z.object({
  vimeoVideoId: z.string(),
  vimeoVideoName: z.string(),
  vimeoFolderId: z.string().nullable(),
  bunnyVideoId: z.string().nullable(),
  bunnyCollectionId: z.string().nullable(),
  status: videoMigrationStatusSchema,
  error: z.string().nullable(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  encodeProgress: z.number().min(0).max(100),
});

// Complete migration state schema
export const migrationStateSchema = z.object({
  id: z.string(),
  startedAt: z.string(),
  updatedAt: z.string(),
  bunnyLibraryId: z.string(),
  folderMappings: z.array(folderMappingSchema),
  videoMigrations: z.array(videoMigrationSchema),
  status: migrationStateStatusSchema,
});

// Type inference from schema
export type ValidatedMigrationState = z.infer<typeof migrationStateSchema>;

/**
 * Validates migration state data against the schema
 * Returns the validated data or null if invalid
 */
export function validateMigrationState(data: unknown): ValidatedMigrationState | null {
  const result = migrationStateSchema.safeParse(data);
  if (result.success) {
    return result.data;
  }
  return null;
}

/**
 * Gets validation errors for migration state data
 */
export function getMigrationStateErrors(data: unknown): string[] {
  const result = migrationStateSchema.safeParse(data);
  if (result.success) {
    return [];
  }
  return result.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`);
}
