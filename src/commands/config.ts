import { input, password, confirm } from '@inquirer/prompts';
import chalk from 'chalk';
import { createVimeoClient } from '../services/vimeo';
import { createBunnyClient } from '../services/bunny';
import {
  setVimeoConfigAsync,
  setBunnyConfigAsync,
  getConfig,
  getConfigPath,
  clearConfigAsync,
  isUsingKeychain,
  getVimeoTokenAsync,
  getBunnyLibraryApiKeyAsync,
  getBunnyLibraryIdAsync,
} from '../utils/config';
import { logger } from '../utils/logger';
import { createSpinner } from '../utils/progress';

export async function configCommand(): Promise<void> {
  logger.header('Vimeo to Bunny Migration - Configuration');

  // Check if using secure keychain storage
  const usingKeychain = await isUsingKeychain();

  // Check for existing credentials (from keychain or config file)
  const existingVimeoToken = await getVimeoTokenAsync();
  const existingBunnyApiKey = await getBunnyLibraryApiKeyAsync();
  const hasVimeoConfig = !!existingVimeoToken;
  const hasBunnyConfig = !!existingBunnyApiKey;

  if (hasVimeoConfig || hasBunnyConfig) {
    logger.info('Current configuration:');
    logger.info(`  Vimeo: ${hasVimeoConfig ? chalk.green('Configured') : chalk.gray('Not configured')}`);
    logger.info(`  Bunny: ${hasBunnyConfig ? chalk.green('Configured') : chalk.gray('Not configured')}`);
    logger.info(`  Storage: ${usingKeychain ? chalk.green('System Keychain (secure)') : chalk.yellow('Config file')}`);
    logger.newline();

    const reconfigure = await confirm({
      message: 'Do you want to reconfigure?',
      default: false,
    });

    if (!reconfigure) {
      logger.info('Configuration unchanged.');
      return;
    }
  }

  // Vimeo configuration
  logger.newline();
  logger.info(chalk.bold('Vimeo Configuration'));
  logger.info('Get your access token from: https://developer.vimeo.com/apps');
  logger.info('Required scopes: public, private, video_files');
  logger.newline();

  const vimeoToken = await password({
    message: 'Vimeo access token:',
    mask: '*',
  });

  // Validate Vimeo credentials
  const vimeoSpinner = createSpinner('Validating Vimeo credentials...').start();
  try {
    const vimeoClient = createVimeoClient(vimeoToken);
    await vimeoClient.validateCredentials();
    const accountInfo = await vimeoClient.getAccountInfo();
    vimeoSpinner.succeed(`Vimeo connected: ${accountInfo.name} (${accountInfo.account})`);

    if (!accountInfo.hasDownloadAccess) {
      logger.warn(
        'Warning: Your Vimeo account may not have download access. ' +
          'Standard plan or above is required for video download links.'
      );
    }

    await setVimeoConfigAsync(vimeoToken);
  } catch (error) {
    vimeoSpinner.fail('Vimeo validation failed');
    logger.error(error instanceof Error ? error.message : 'Unknown error');
    return;
  }

  // Bunny configuration
  logger.newline();
  logger.info(chalk.bold('Bunny Stream Configuration'));
  logger.info('Get your Stream Library API key from your Bunny Stream library settings.');
  logger.info('Navigate to: Stream Library → API → Library API Key');
  logger.newline();

  const bunnyLibraryId = await input({
    message: 'Bunny Stream Library ID:',
  });

  const bunnyLibraryApiKey = await password({
    message: 'Bunny Stream Library API key:',
    mask: '*',
  });

  // Validate Bunny credentials
  const bunnySpinner = createSpinner('Validating Bunny credentials...').start();
  try {
    const bunnyClient = createBunnyClient(bunnyLibraryApiKey, bunnyLibraryId);
    await bunnyClient.validateCredentials();
    const libraryInfo = await bunnyClient.getLibraryInfo();
    bunnySpinner.succeed(
      `Bunny connected: ${libraryInfo.name} (${libraryInfo.videoCount} existing videos)`
    );

    await setBunnyConfigAsync(bunnyLibraryApiKey, bunnyLibraryId);

    // Verify the configuration was saved correctly
    const savedLibraryId = await getBunnyLibraryIdAsync();
    if (savedLibraryId !== bunnyLibraryId) {
      logger.warn(
        `Warning: Saved library ID (${savedLibraryId}) differs from configured value (${bunnyLibraryId}). ` +
        'This may indicate a keychain issue. Try running "vimeo2bunny config:reset" and reconfiguring.'
      );
    }
  } catch (error) {
    bunnySpinner.fail('Bunny validation failed');
    logger.error(error instanceof Error ? error.message : 'Unknown error');
    return;
  }

  logger.newline();
  logger.success('Configuration saved successfully!');

  // Show where credentials are stored
  const finalUsingKeychain = await isUsingKeychain();
  if (finalUsingKeychain) {
    logger.info('Credentials stored securely in system keychain');
  } else {
    logger.info(`Config file: ${getConfigPath()}`);
    logger.warn('Note: Keychain not available. Credentials stored in config file.');
  }

  logger.newline();
  logger.info('Next steps:');
  logger.info('  1. Run "vimeo2bunny list" to see your Vimeo content');
  logger.info('  2. Run "vimeo2bunny migrate --dry-run" to preview the migration');
  logger.info('  3. Run "vimeo2bunny migrate" to start the migration');
}

export async function configResetCommand(): Promise<void> {
  const shouldReset = await confirm({
    message: 'Are you sure you want to clear all configuration?',
    default: false,
  });

  if (shouldReset) {
    await clearConfigAsync();
    logger.success('Configuration cleared (including keychain credentials).');
  } else {
    logger.info('Configuration unchanged.');
  }
}
