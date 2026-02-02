import chalk from 'chalk';
import { confirm } from '@inquirer/prompts';
import { createVimeoClient } from '../services/vimeo';
import { createBunnyClient } from '../services/bunny';
import { createMigrationService } from '../services/migration';
import {
  getVimeoTokenAsync,
  getBunnyLibraryApiKeyAsync,
  getBunnyLibraryIdAsync,
} from '../utils/config';
import { logger, formatBytes, formatDuration } from '../utils/logger';
import { createSpinner, renderMigrationProgress, renderSummary, createProgressTracker } from '../utils/progress';
import { MigrateOptions, MigrationState } from '../types';
import { DEFAULT_REQUEST_TIMEOUT, DEFAULT_PROCESSING_TIMEOUT } from '../utils/constants';

export async function migrateCommand(options: MigrateOptions): Promise<void> {
  const vimeoToken = await getVimeoTokenAsync();
  const bunnyLibraryApiKey = await getBunnyLibraryApiKeyAsync();
  const libraryId = options.libraryId || await getBunnyLibraryIdAsync();

  // Check Vimeo config
  if (!vimeoToken) {
    logger.error('Vimeo not configured. Run "vimeo2bunny config" first.');
    process.exit(1);
  }

  // Check Bunny config
  if (!bunnyLibraryApiKey || !libraryId) {
    logger.error('Bunny Stream not configured. Run "vimeo2bunny config" first.');
    process.exit(1);
  }

  logger.header('Vimeo to Bunny Stream Migration');

  // Convert timeout options to milliseconds
  const requestTimeoutMs = options.requestTimeout
    ? options.requestTimeout * 1000
    : DEFAULT_REQUEST_TIMEOUT;
  const processingTimeoutMs = options.processingTimeout
    ? options.processingTimeout * 60 * 1000
    : DEFAULT_PROCESSING_TIMEOUT;

  // Create clients with timeout configuration
  const vimeoClient = createVimeoClient(vimeoToken, requestTimeoutMs);
  const bunnyClient = createBunnyClient(bunnyLibraryApiKey, libraryId, requestTimeoutMs, processingTimeoutMs);

  // Validate connections
  const spinner = createSpinner('Validating connections...').start();

  let bunnyVideoCount = 0;

  try {
    await vimeoClient.validateCredentials();
    const vimeoAccount = await vimeoClient.getAccountInfo();
    spinner.text = 'Vimeo connected, checking Bunny...';

    await bunnyClient.validateCredentials();
    const bunnyLibrary = await bunnyClient.getLibraryInfo();
    bunnyVideoCount = bunnyLibrary.videoCount;

    spinner.succeed('Both services connected');

    logger.info(`Vimeo account: ${vimeoAccount.name} (${vimeoAccount.account})`);
    logger.info(`Bunny library: ${bunnyLibrary.name} (${bunnyLibrary.videoCount} existing videos)`);

    if (!vimeoAccount.hasDownloadAccess) {
      logger.warn(
        'Warning: Your Vimeo account may not have download access. ' +
          'Some videos may fail to migrate.'
      );
    }
  } catch (error) {
    spinner.fail('Connection validation failed');
    logger.error(error instanceof Error ? error.message : 'Unknown error');
    process.exit(1);
  }

  // Create migration service
  const migrationService = createMigrationService(vimeoClient, bunnyClient);

  // Get summary
  logger.newline();
  const summary = await migrationService.getSummary(options.folder);

  logger.info(chalk.bold('Migration Summary:'));
  logger.info(`  Vimeo: ${summary.totalVideos} videos in ${summary.totalFolders} folders`);
  logger.info(`  Bunny: ${bunnyVideoCount} existing videos (${summary.alreadyMigrated} synced from Vimeo)`);
  logger.newline();

  logger.info('Status:');
  logger.info(`  - Already migrated: ${summary.alreadyMigrated}`);
  logger.info(`  - New to migrate: ${summary.newVideos}`);

  if (summary.totalDuration > 0) {
    logger.info(`  - Total duration: ${formatDuration(summary.totalDuration)}`);
  }
  if (summary.totalSize > 0) {
    logger.info(`  - Estimated size: ${formatBytes(summary.totalSize)}`);
  }

  logger.newline();

  // If all videos are already migrated, inform user and exit
  if (summary.newVideos === 0 && summary.totalVideos > 0) {
    logger.success('All videos have already been migrated!');
    logger.info('Check your Bunny Stream dashboard to verify the videos.');
    process.exit(0);
  }

  // Show videos to migrate
  if (summary.newVideosList.length > 0) {
    logger.info(`Videos to migrate (${summary.newVideos}):`);
    summary.newVideosList.forEach((v) => {
      const folderInfo = v.folder ? ` (${v.folder})` : ' (uncategorized)';
      logger.info(`  - ${v.name}${folderInfo}`);
    });
    logger.newline();
  }

  // Show verbose migrated list if --verbose flag is set
  if (options.verbose && summary.migratedVideosList.length > 0) {
    logger.info(`Already migrated (${summary.alreadyMigrated}):`);
    summary.migratedVideosList.forEach((v) => {
      const folderInfo = v.folder ? ` (${v.folder})` : ' (uncategorized)';
      logger.info(`  - ${v.name}${folderInfo}`);
    });
    logger.newline();
  }

  // Dry run mode
  if (options.dryRun) {
    logger.info(chalk.yellow('DRY RUN MODE - No changes will be made'));
    logger.newline();

    await migrationService.runMigration(libraryId, {
      dryRun: true,
      folderId: options.folder,
    });

    logger.newline();
    logger.info('To run the actual migration, remove the --dry-run flag.');
    return;
  }

  // Confirm migration
  const shouldProceed = await confirm({
    message: `Proceed with migrating ${summary.newVideos} videos?`,
    default: true,
  });

  if (!shouldProceed) {
    logger.info('Migration cancelled.');
    return;
  }

  // Run migration
  const startTime = new Date();
  const tracker = createProgressTracker(summary.totalVideos);

  logger.newline();
  logger.info('Starting migration...');
  logger.info(`Concurrency: ${options.concurrency || 3} parallel transfers`);
  logger.newline();

  try {
    const state = await migrationService.runMigration(libraryId, {
      dryRun: false,
      folderId: options.folder,
      concurrency: options.concurrency || 3,
      resume: options.resume,
      onProgress: (migrationState: MigrationState) => {
        // Update tracker
        tracker.completed = migrationState.videoMigrations.filter(
          (m) => m.status === 'completed'
        ).length;
        tracker.failed = migrationState.videoMigrations.filter(
          (m) => m.status === 'failed'
        ).length;
        tracker.processing = migrationState.videoMigrations.filter(
          (m) => m.status === 'processing' || m.status === 'fetching'
        ).length;
        tracker.pending = migrationState.videoMigrations.filter(
          (m) => m.status === 'pending'
        ).length;
      },
    });

    // Final summary
    renderSummary(tracker, startTime);

    // Show failed videos if any
    const failed = state.videoMigrations.filter((m) => m.status === 'failed');
    if (failed.length > 0) {
      logger.newline();
      logger.error('Failed videos:');
      failed.forEach((m) => {
        logger.error(`  - ${m.vimeoVideoName}: ${m.error}`);
      });

      logger.newline();
      logger.info(
        'You can resume the migration to retry failed videos: vimeo2bunny migrate --resume'
      );
    }

    // Success message
    if (state.status === 'completed') {
      logger.newline();
      logger.success('Migration completed successfully!');
      logger.info('Check your Bunny Stream dashboard to verify the videos.');
    }

    // Exit cleanly (axios keep-alive connections prevent automatic exit)
    process.exit(0);
  } catch (error) {
    logger.error('Migration failed:');
    logger.error(error instanceof Error ? error.message : 'Unknown error');
    logger.newline();
    logger.info('You can resume the migration: vimeo2bunny migrate --resume');
    process.exit(1);
  }
}
