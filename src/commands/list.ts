import chalk from 'chalk';
import { createVimeoClient } from '../services/vimeo';
import { getVimeoTokenAsync } from '../utils/config';
import { logger, formatBytes, formatDuration } from '../utils/logger';
import { createSpinner } from '../utils/progress';
import { ListOptions } from '../types';
import { stripAnsi } from '../utils/security';

export async function listCommand(options: ListOptions): Promise<void> {
  const vimeoToken = await getVimeoTokenAsync();

  if (!vimeoToken) {
    logger.error('Vimeo not configured. Run "vimeo2bunny config" first.');
    process.exit(1);
  }

  const vimeoClient = createVimeoClient(vimeoToken);

  // Validate credentials
  const spinner = createSpinner('Connecting to Vimeo...').start();
  try {
    await vimeoClient.validateCredentials();
    spinner.succeed('Connected to Vimeo');
  } catch (error) {
    spinner.fail('Failed to connect to Vimeo');
    logger.error(error instanceof Error ? error.message : 'Unknown error');
    process.exit(1);
  }

  const showFolders = options.folders || (!options.folders && !options.videos);
  const showVideos = options.videos || (!options.folders && !options.videos);

  if (showFolders) {
    await listFolders(vimeoClient);
  }

  if (showVideos) {
    await listVideos(vimeoClient);
  }
}

async function listFolders(vimeoClient: ReturnType<typeof createVimeoClient>): Promise<void> {
  const spinner = createSpinner('Fetching folders...').start();

  try {
    const folders = await vimeoClient.listFolders();
    spinner.succeed(`Found ${folders.length} folders`);

    if (folders.length === 0) {
      logger.info('No folders found.');
      return;
    }

    logger.newline();
    logger.header('Folders');

    const tableData = folders.map((folder) => ({
      ID: vimeoClient.extractIdFromUri(folder.uri),
      Name: stripAnsi(folder.name),
      Videos: folder.metadata.connections.videos.total,
      Modified: new Date(folder.modified_time).toLocaleDateString(),
    }));

    logger.table(tableData);
  } catch (error) {
    spinner.fail('Failed to fetch folders');
    logger.error(error instanceof Error ? error.message : 'Unknown error');
  }
}

async function listVideos(vimeoClient: ReturnType<typeof createVimeoClient>): Promise<void> {
  const spinner = createSpinner('Fetching videos...').start();

  try {
    const { folders, videos, uncategorizedVideos } =
      await vimeoClient.getAllVideosWithFolders();

    let totalVideos = uncategorizedVideos.length;
    videos.forEach((v) => (totalVideos += v.length));

    spinner.succeed(`Found ${totalVideos} videos in ${folders.length} folders`);

    logger.newline();
    logger.header('Videos by Folder');

    // Display videos by folder
    for (const folder of folders) {
      const folderId = vimeoClient.extractIdFromUri(folder.uri);
      const folderVideos = videos.get(folderId) || [];

      if (folderVideos.length === 0) continue;

      // Sanitize folder name to prevent terminal injection
      const safeFolderName = stripAnsi(folder.name);
      logger.info(chalk.bold(`📁 ${safeFolderName}`));

      for (const video of folderVideos) {
        const videoId = vimeoClient.extractVideoIdFromUri(video.uri);
        const duration = formatDuration(video.duration);
        const resolution = `${video.width}x${video.height}`;
        const hasDownload = video.download && video.download.length > 0;
        const downloadIcon = hasDownload ? chalk.green('✓') : chalk.red('✗');

        // Sanitize video name to prevent terminal injection
        const safeVideoName = stripAnsi(video.name);
        logger.info(
          `   └─ ${safeVideoName} (${duration}, ${resolution}) [Download: ${downloadIcon}]`
        );
      }

      logger.newline();
    }

    // Display uncategorized videos
    if (uncategorizedVideos.length > 0) {
      logger.info(chalk.bold('📁 (Uncategorized)'));

      for (const video of uncategorizedVideos) {
        const duration = formatDuration(video.duration);
        const resolution = `${video.width}x${video.height}`;
        const hasDownload = video.download && video.download.length > 0;
        const downloadIcon = hasDownload ? chalk.green('✓') : chalk.red('✗');

        // Sanitize video name to prevent terminal injection
        const safeVideoName = stripAnsi(video.name);
        logger.info(
          `   └─ ${safeVideoName} (${duration}, ${resolution}) [Download: ${downloadIcon}]`
        );
      }

      logger.newline();
    }

    // Summary
    logger.header('Summary');

    let totalDuration = 0;
    let totalSize = 0;
    let videosWithDownload = 0;

    const allVideos = [...uncategorizedVideos];
    videos.forEach((v) => allVideos.push(...v));

    for (const video of allVideos) {
      totalDuration += video.duration || 0;
      if (video.download && video.download.length > 0) {
        totalSize += video.download[0].size || 0;
        videosWithDownload++;
      }
    }

    logger.info(`Total folders: ${folders.length}`);
    logger.info(`Total videos: ${totalVideos}`);
    logger.info(`Total duration: ${formatDuration(totalDuration)}`);
    logger.info(`Estimated size: ${formatBytes(totalSize)}`);
    logger.info(
      `Videos with download links: ${videosWithDownload}/${totalVideos}`
    );

    if (videosWithDownload < totalVideos) {
      logger.newline();
      logger.warn(
        `${totalVideos - videosWithDownload} videos don't have download links. ` +
          'These may require a Vimeo Pro/Premium/Business account to migrate.'
      );
    }
  } catch (error) {
    spinner.fail('Failed to fetch videos');
    logger.error(error instanceof Error ? error.message : 'Unknown error');
  }
}
