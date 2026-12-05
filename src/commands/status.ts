import chalk from 'chalk';
import { loadMigrationState, clearMigrationState } from '../utils/config';
import { logger, formatDuration } from '../utils/logger';
import { confirm } from '@inquirer/prompts';

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, max - 1) + '…';
}

export async function statusCommand(): Promise<void> {
  const state = loadMigrationState();

  if (!state) {
    logger.info('No migration in progress.');
    logger.info('Start a new migration with: vimeo2bunny migrate');
    return;
  }

  logger.header('Migration Status');

  // Basic info
  logger.info(`Migration ID: ${state.id}`);
  logger.info(`Started: ${new Date(state.startedAt).toLocaleString()}`);
  logger.info(`Last updated: ${new Date(state.updatedAt).toLocaleString()}`);
  logger.info(`Status: ${getStatusBadge(state.status)}`);
  logger.info(`Library ID: ${state.bunnyLibraryId}`);

  logger.newline();

  // Folder mappings
  if (state.folderMappings.length > 0) {
    logger.info(chalk.bold('Folder Mappings:'));
    state.folderMappings.forEach((mapping) => {
      logger.info(
        `  ${mapping.vimeoFolderName} → ${mapping.bunnyCollectionId}`
      );
    });
    logger.newline();
  }

  // Video statistics
  const completed = state.videoMigrations.filter((m) => m.status === 'completed');
  const failed = state.videoMigrations.filter((m) => m.status === 'failed');
  const pending = state.videoMigrations.filter((m) => m.status === 'pending');
  const processing = state.videoMigrations.filter(
    (m) => m.status === 'processing' || m.status === 'fetching'
  );

  logger.info(chalk.bold('Video Migration Status:'));
  logger.info(`  Total: ${state.videoMigrations.length}`);
  logger.info(`  ${chalk.green('Completed')}: ${completed.length}`);
  logger.info(`  ${chalk.yellow('Processing')}: ${processing.length}`);
  logger.info(`  ${chalk.gray('Pending')}: ${pending.length}`);
  logger.info(`  ${chalk.red('Failed')}: ${failed.length}`);

  // Progress bar
  const total = state.videoMigrations.length;
  if (total > 0) {
    const percent = Math.round((completed.length / total) * 100);
    const barLength = 30;
    const filledLength = Math.round((percent / 100) * barLength);
    const bar =
      chalk.green('█'.repeat(filledLength)) +
      chalk.gray('░'.repeat(barLength - filledLength));
    logger.newline();
    logger.info(`Progress: [${bar}] ${percent}%`);
  }

  // Show completed video mappings (Vimeo → Bunny)
  if (completed.length > 0) {
    logger.newline();
    logger.info(chalk.bold('Video Mappings (Vimeo → Bunny):'));
    logger.table(
      completed.map((m) => ({
        'Vimeo ID': m.vimeoVideoId || '(unknown)',
        'Title': truncate(m.vimeoVideoName || '(untitled)', 40),
        'Bunny GUID': m.bunnyVideoId || '(missing)',
      }))
    );
  }

  // Show failed videos
  if (failed.length > 0) {
    logger.newline();
    logger.info(chalk.bold.red('Failed Videos:'));
    failed.forEach((video) => {
      logger.info(`  ${chalk.red('✗')} ${video.vimeoVideoName}`);
      logger.info(`    Error: ${video.error}`);
    });
  }

  // Show currently processing
  if (processing.length > 0) {
    logger.newline();
    logger.info(chalk.bold.yellow('Currently Processing:'));
    processing.forEach((video) => {
      const progress =
        video.encodeProgress > 0 ? ` (${video.encodeProgress}%)` : '';
      logger.info(`  ${chalk.yellow('⟳')} ${video.vimeoVideoName}${progress}`);
    });
  }

  // Actions
  logger.newline();

  if (state.status === 'in_progress' || failed.length > 0 || pending.length > 0) {
    logger.info('Actions:');
    logger.info('  Resume migration: vimeo2bunny migrate --resume');
  }

  if (state.status === 'completed' || state.status === 'failed') {
    const shouldClear = await confirm({
      message: 'Clear migration state?',
      default: false,
    });

    if (shouldClear) {
      clearMigrationState();
      logger.success('Migration state cleared.');
    }
  }
}

function getStatusBadge(status: string): string {
  switch (status) {
    case 'in_progress':
      return chalk.yellow('● In Progress');
    case 'completed':
      return chalk.green('● Completed');
    case 'failed':
      return chalk.red('● Failed');
    case 'paused':
      return chalk.gray('● Paused');
    default:
      return chalk.gray(`● ${status}`);
  }
}
