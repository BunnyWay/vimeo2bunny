import { VimeoClient } from './vimeo';
import { BunnyClient } from './bunny';
import {
  MigrationState,
  FolderMapping,
  VideoMigration,
  VimeoVideo,
  VimeoFolder,
  BunnyVideoStatus,
  BunnyVideo,
} from '../types';
import {
  saveMigrationState,
  loadMigrationState,
  createNewMigrationState,
} from '../utils/config';
import { logger, formatBytes, formatDuration } from '../utils/logger';
import { createSpinner } from '../utils/progress';
import { DEFAULT_MIGRATION_TIMEOUT } from '../utils/constants';
import {
  validateVideoUrl,
  sanitizeMetadata,
  safeErrorMessage,
  stripAnsi,
} from '../utils/security';

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, max - 1) + '…';
}

export interface MigrationOptions {
  dryRun?: boolean;
  folderId?: string;
  concurrency?: number;
  resume?: boolean;
  onProgress?: (state: MigrationState) => void;
  migrationTimeoutMs?: number;
}

export interface MigrationSummary {
  totalFolders: number;
  totalVideos: number;
  alreadyMigrated: number;
  newVideos: number;
  totalSize: number;
  totalDuration: number;
  folders: Array<{
    name: string;
    videoCount: number;
  }>;
  uncategorizedCount: number;
  newVideosList: Array<{ name: string; folder: string | null }>;
  migratedVideosList: Array<{ name: string; folder: string | null }>;
}

export class MigrationService {
  private vimeo: VimeoClient;
  private bunny: BunnyClient;
  private state: MigrationState | null = null;
  private vimeoIdIndex: Map<string, BunnyVideo> = new Map();

  constructor(vimeo: VimeoClient, bunny: BunnyClient) {
    this.vimeo = vimeo;
    this.bunny = bunny;
  }

  async getSummary(folderId?: string): Promise<MigrationSummary> {
    const spinner = createSpinner('Fetching Vimeo content...').start();

    try {
      let folders: VimeoFolder[] = [];
      let uncategorizedCount = 0;

      // Track videos with their folder names
      const videosWithFolders: Array<{ video: VimeoVideo; folderName: string | null }> = [];

      if (folderId) {
        // Single folder mode
        const videos = await this.vimeo.listVideosInFolder(folderId);
        const allFolders = await this.vimeo.listFolders();
        const folder = allFolders.find(
          (f) => this.vimeo.extractIdFromUri(f.uri) === folderId
        );
        if (folder) {
          folders = [folder];
          videos.forEach((video) => {
            videosWithFolders.push({ video, folderName: folder.name });
          });
        }
      } else {
        // All content
        const result = await this.vimeo.getAllVideosWithFolders();
        folders = result.folders;
        uncategorizedCount = result.uncategorizedVideos.length;

        // Build a map of folder IDs to folder names
        const folderIdToName = new Map<string, string>();
        for (const folder of folders) {
          const id = this.vimeo.extractIdFromUri(folder.uri);
          folderIdToName.set(id, folder.name);
        }

        // Collect videos with their folder names
        for (const [vimeoFolderId, folderVideos] of result.videos) {
          const folderName = folderIdToName.get(vimeoFolderId) || null;
          folderVideos.forEach((video) => {
            videosWithFolders.push({ video, folderName });
          });
        }

        // Add uncategorized videos
        result.uncategorizedVideos.forEach((video) => {
          videosWithFolders.push({ video, folderName: null });
        });
      }

      spinner.text = 'Checking for existing videos in Bunny...';

      // Check for already migrated videos
      const bunnyVideos = await this.bunny.listVideos();
      const vimeoIdIndex = this.bunny.buildVimeoIdIndex(bunnyVideos);

      let alreadyMigrated = 0;
      const newVideosList: Array<{ name: string; folder: string | null }> = [];
      const migratedVideosList: Array<{ name: string; folder: string | null }> = [];

      for (const { video, folderName } of videosWithFolders) {
        const videoId = this.vimeo.extractVideoIdFromUri(video.uri);

        if (vimeoIdIndex.has(videoId)) {
          alreadyMigrated++;
          migratedVideosList.push({ name: video.name, folder: folderName });
        } else {
          newVideosList.push({ name: video.name, folder: folderName });
        }
      }

      spinner.succeed('Content fetched');

      // Calculate totals
      let totalSize = 0;
      let totalDuration = 0;

      for (const { video } of videosWithFolders) {
        totalDuration += video.duration || 0;
        // Size from download links if available
        if (video.download && video.download.length > 0) {
          totalSize += video.download[0].size || 0;
        }
      }

      return {
        totalFolders: folders.length,
        totalVideos: videosWithFolders.length,
        alreadyMigrated,
        newVideos: videosWithFolders.length - alreadyMigrated,
        totalSize,
        totalDuration,
        folders: folders.map((f) => ({
          name: f.name,
          videoCount: f.metadata.connections.videos.total,
        })),
        uncategorizedCount,
        newVideosList,
        migratedVideosList,
      };
    } catch (error) {
      spinner.fail('Failed to fetch content');
      throw error;
    }
  }

  async runMigration(
    libraryId: string,
    options: MigrationOptions = {}
  ): Promise<MigrationState> {
    const { dryRun = false, folderId, concurrency = 3, resume = false } = options;

    // Load or create migration state
    if (resume) {
      const existingState = loadMigrationState();
      if (existingState && existingState.status === 'in_progress') {
        logger.info('Resuming previous migration...');
        this.state = existingState;
      } else {
        logger.warn('No active migration to resume. Starting fresh.');
        this.state = createNewMigrationState(libraryId);
      }
    } else {
      this.state = createNewMigrationState(libraryId);
    }

    try {
      // Phase 1: Fetch Vimeo content
      if (!dryRun) {
        logger.header('Phase 1: Discovering Vimeo content');
      }

      const { folders, videos, uncategorizedVideos } =
        await this.vimeo.getAllVideosWithFolders();

      // Filter to specific folder if requested
      let targetFolders = folders;
      let targetVideos = videos;
      let targetUncategorized = uncategorizedVideos;

      if (folderId) {
        targetFolders = folders.filter(
          (f) => this.vimeo.extractIdFromUri(f.uri) === folderId
        );
        targetVideos = new Map(
          [...videos].filter(([key]) => key === folderId)
        );
        targetUncategorized = [];
      }

      if (!dryRun) {
        logger.success(
          `Found ${targetFolders.length} folders and ${this.countVideos(targetVideos, targetUncategorized)} videos`
        );

        // Build vimeoId index from existing Bunny videos for duplicate detection
        logger.info('Checking for existing videos in Bunny...');
        const bunnyVideos = await this.bunny.listVideos();
        this.vimeoIdIndex = this.bunny.buildVimeoIdIndex(bunnyVideos);
        if (this.vimeoIdIndex.size > 0) {
          logger.info(`Found ${this.vimeoIdIndex.size} previously synced videos`);
        }
      }

      if (dryRun) {
        this.logDryRunPlan(targetFolders, targetVideos, targetUncategorized);
        return this.state;
      }

      // Phase 2: Create Bunny collections
      logger.header('Phase 2: Creating Bunny collections');

      for (const folder of targetFolders) {
        const folderId = this.vimeo.extractIdFromUri(folder.uri);

        // Check if already mapped
        const existingMapping = this.state.folderMappings.find(
          (m) => m.vimeoFolderId === folderId
        );

        if (existingMapping) {
          logger.debug(`Collection already exists: ${folder.name}`);
          continue;
        }

        const collection = await this.bunny.getOrCreateCollection(folder.name);

        this.state.folderMappings.push({
          vimeoFolderId: folderId,
          vimeoFolderName: folder.name,
          bunnyCollectionId: collection.guid,
          bunnyCollectionName: collection.name,
        });

        logger.success(`Created/found collection: ${folder.name}`);
        saveMigrationState(this.state);
      }

      // Phase 3: Initialize video migrations
      logger.header('Phase 3: Preparing video migrations');

      // Add videos from folders
      for (const [vimeoFolderId, folderVideos] of targetVideos) {
        const mapping = this.state.folderMappings.find(
          (m) => m.vimeoFolderId === vimeoFolderId
        );

        for (const video of folderVideos) {
          const videoId = this.vimeo.extractVideoIdFromUri(video.uri);

          // Check if already tracked
          if (this.state.videoMigrations.find((m) => m.vimeoVideoId === videoId)) {
            continue;
          }

          this.state.videoMigrations.push({
            vimeoVideoId: videoId,
            vimeoVideoName: video.name,
            vimeoFolderId,
            bunnyVideoId: null,
            bunnyCollectionId: mapping?.bunnyCollectionId || null,
            status: 'pending',
            error: null,
            startedAt: null,
            completedAt: null,
            encodeProgress: 0,
          });
        }
      }

      // Add uncategorized videos
      for (const video of targetUncategorized) {
        const videoId = this.vimeo.extractVideoIdFromUri(video.uri);

        if (this.state.videoMigrations.find((m) => m.vimeoVideoId === videoId)) {
          continue;
        }

        this.state.videoMigrations.push({
          vimeoVideoId: videoId,
          vimeoVideoName: video.name,
          vimeoFolderId: null,
          bunnyVideoId: null,
          bunnyCollectionId: null,
          status: 'pending',
          error: null,
          startedAt: null,
          completedAt: null,
          encodeProgress: 0,
        });
      }

      saveMigrationState(this.state);
      logger.success(`Prepared ${this.state.videoMigrations.length} videos for migration`);

      // Phase 4: Migrate videos
      logger.header('Phase 4: Migrating videos');

      const pendingMigrations = this.state.videoMigrations.filter(
        (m) => m.status === 'pending' || m.status === 'fetching'
      );

      logger.info(`Migrating ${pendingMigrations.length} videos (concurrency: ${concurrency})`);

      const migrationTimeout = options.migrationTimeoutMs ?? DEFAULT_MIGRATION_TIMEOUT;

      // Process in batches
      for (let i = 0; i < pendingMigrations.length; i += concurrency) {
        const batch = pendingMigrations.slice(i, i + concurrency);
        await Promise.all(
          batch.map((migration) => this.migrateVideoWithTimeout(migration, migrationTimeout))
        );

        if (options.onProgress) {
          options.onProgress(this.state);
        }
      }

      // Update final status
      const failed = this.state.videoMigrations.filter((m) => m.status === 'failed');
      const completed = this.state.videoMigrations.filter((m) => m.status === 'completed');

      if (failed.length === 0) {
        this.state.status = 'completed';
      } else if (completed.length === 0) {
        this.state.status = 'failed';
      } else {
        this.state.status = 'completed'; // Partial success
      }

      saveMigrationState(this.state);

      // Final summary
      this.logFinalSummary();

      return this.state;
    } catch (error) {
      if (this.state) {
        this.state.status = 'failed';
        saveMigrationState(this.state);
      }
      throw error;
    }
  }

  private async migrateVideoWithTimeout(migration: VideoMigration, timeoutMs: number): Promise<void> {
    const timeoutPromise = new Promise<void>((_, reject) => {
      setTimeout(() => {
        reject(new Error(`Migration timeout after ${Math.round(timeoutMs / 60000)} minutes`));
      }, timeoutMs);
    });

    try {
      await Promise.race([
        this.migrateVideo(migration),
        timeoutPromise,
      ]);
    } catch (error) {
      if (error instanceof Error && error.message.includes('Migration timeout')) {
        migration.status = 'failed';
        migration.error = error.message;
        logger.error(`Timeout: ${migration.vimeoVideoName} - ${migration.error}`);
        saveMigrationState(this.state!);
      }
      // Other errors are already handled by migrateVideo
    }
  }

  private async migrateVideo(migration: VideoMigration): Promise<void> {
    const { vimeoVideoId, vimeoVideoName, bunnyCollectionId } = migration;

    try {
      // Check if video already exists in Bunny (via vimeoId metaTag)
      const existingBunnyVideo = this.vimeoIdIndex.get(vimeoVideoId);
      if (existingBunnyVideo) {
        migration.bunnyVideoId = existingBunnyVideo.guid;
        migration.status = 'completed';
        migration.completedAt = new Date().toISOString();
        logger.info(`Already synced: ${vimeoVideoName}`);
        saveMigrationState(this.state!);
        return;
      }

      migration.status = 'fetching';
      migration.startedAt = new Date().toISOString();
      saveMigrationState(this.state!);

      // Get fresh download URL
      const downloadInfo = await this.vimeo.getVideoDownloadLink(vimeoVideoId);

      if (!downloadInfo) {
        throw new Error('No download link available');
      }

      // Validate URL is from trusted Vimeo CDN (security check)
      const urlValidation = validateVideoUrl(downloadInfo.link);
      if (!urlValidation.valid) {
        throw new Error(`Invalid download URL: ${urlValidation.error}`);
      }

      // Sanitize video name for safe display
      const safeVideoName = stripAnsi(vimeoVideoName);
      logger.info(`Migrating: ${safeVideoName}`);

      // Fetch video to Bunny
      const result = await this.bunny.fetchVideoFromUrl(
        {
          url: downloadInfo.link,
          title: vimeoVideoName,
        },
        bunnyCollectionId || undefined
      );

      if (!result.success || !result.videoId) {
        throw new Error(result.error || 'Failed to initiate fetch');
      }

      migration.bunnyVideoId = result.videoId;
      migration.status = 'processing';
      saveMigrationState(this.state!);

      // Get original video for metadata
      const originalVideo = await this.vimeo.getVideo(vimeoVideoId);

      // Sanitize metadata before sending to Bunny (XSS prevention)
      const rawMetadata = {
        description: originalVideo.description || undefined,
        tags: originalVideo.tags.map((t) => t.name),
      };
      const sanitizedMetadata = sanitizeMetadata(rawMetadata);

      // Set all metaTags in ONE call (vimeoId + description + tags)
      // This prevents the vimeoId from being overwritten since Bunny API replaces the entire metaTags array
      await this.bunny.setVideoMetadata(result.videoId, {
        vimeoId: vimeoVideoId,
        ...sanitizedMetadata,
      });

      // Wait for processing (with progress updates)
      const processResult = await this.bunny.waitForVideoProcessing(
        result.videoId,
        (progress, status) => {
          migration.encodeProgress = progress;
          if (status === BunnyVideoStatus.Finished) {
            migration.status = 'completed';
          }
          saveMigrationState(this.state!);
        }
      );

      if (processResult.success) {
        migration.status = 'completed';
        migration.completedAt = new Date().toISOString();
        logger.success(`Completed: ${vimeoVideoName}`);
      } else {
        throw new Error(processResult.error || 'Processing failed');
      }
    } catch (error) {
      migration.status = 'failed';
      migration.error = safeErrorMessage(error, 'Migration failed');
      const safeVideoName = stripAnsi(vimeoVideoName);
      logger.error(`Failed: ${safeVideoName} - ${migration.error}`);
    }

    saveMigrationState(this.state!);
  }

  private countVideos(
    videos: Map<string, VimeoVideo[]>,
    uncategorized: VimeoVideo[]
  ): number {
    let count = uncategorized.length;
    videos.forEach((v) => (count += v.length));
    return count;
  }

  private logDryRunPlan(
    folders: VimeoFolder[],
    videos: Map<string, VimeoVideo[]>,
    uncategorized: VimeoVideo[]
  ): void {
    logger.newline();
    logger.info('Migration plan:');
    logger.newline();

    for (const folder of folders) {
      const folderId = this.vimeo.extractIdFromUri(folder.uri);
      const folderVideos = videos.get(folderId) || [];
      const safeFolderName = stripAnsi(folder.name);
      logger.info(`📁 ${safeFolderName} (${folderVideos.length} videos)`);

      for (const video of folderVideos) {
        const safeVideoName = stripAnsi(video.name);
        logger.info(`   └─ ${safeVideoName}`);
      }
    }

    if (uncategorized.length > 0) {
      logger.info(`📁 (Uncategorized) (${uncategorized.length} videos)`);
      for (const video of uncategorized) {
        const safeVideoName = stripAnsi(video.name);
        logger.info(`   └─ ${safeVideoName}`);
      }
    }

    logger.newline();
    logger.info('Total:');
    logger.info(`  - ${folders.length} folders → Bunny collections`);
    logger.info(`  - ${this.countVideos(videos, uncategorized)} videos to migrate`);
  }

  private logFinalSummary(): void {
    if (!this.state) return;

    const completed = this.state.videoMigrations.filter((m) => m.status === 'completed');
    const failed = this.state.videoMigrations.filter((m) => m.status === 'failed');
    const pending = this.state.videoMigrations.filter((m) => m.status === 'pending');

    logger.header('Migration Complete');

    logger.info(`Total videos: ${this.state.videoMigrations.length}`);
    logger.success(`Completed: ${completed.length}`);

    if (failed.length > 0) {
      logger.error(`Failed: ${failed.length}`);
      logger.newline();
      logger.info('Failed videos:');
      failed.forEach((m) => {
        logger.error(`  - ${m.vimeoVideoName}: ${m.error}`);
      });
    }

    if (pending.length > 0) {
      logger.warn(`Pending: ${pending.length}`);
    }

    if (completed.length > 0) {
      logger.newline();
      logger.info('Video mappings (Vimeo → Bunny):');
      logger.table(
        completed.map((m) => ({
          'Vimeo ID': m.vimeoVideoId || '(unknown)',
          'Title': truncate(stripAnsi(m.vimeoVideoName) || '(untitled)', 40),
          'Bunny GUID': m.bunnyVideoId || '(missing)',
        }))
      );
    }

    if (this.state.folderMappings.length > 0) {
      logger.newline();
      logger.info('Collections created:');
      this.state.folderMappings.forEach((m) => {
        logger.info(`  - ${m.vimeoFolderName} → ${m.bunnyCollectionId}`);
      });
    }
  }

  getState(): MigrationState | null {
    return this.state || loadMigrationState();
  }
}

export function createMigrationService(
  vimeo: VimeoClient,
  bunny: BunnyClient
): MigrationService {
  return new MigrationService(vimeo, bunny);
}
