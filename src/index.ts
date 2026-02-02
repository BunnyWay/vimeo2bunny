#!/usr/bin/env node

import { Command, InvalidArgumentError } from 'commander';
import dotenv from 'dotenv';
import { configCommand, configResetCommand } from './commands/config';
import { listCommand } from './commands/list';
import { migrateCommand } from './commands/migrate';
import { statusCommand } from './commands/status';

// Load environment variables
dotenv.config();

// CLI option validation functions
function validateConcurrency(value: string): number {
  const parsed = parseInt(value, 10);
  if (isNaN(parsed)) {
    throw new InvalidArgumentError('Concurrency must be a number');
  }
  if (parsed < 1 || parsed > 20) {
    throw new InvalidArgumentError('Concurrency must be between 1 and 20');
  }
  return parsed;
}

function validateRequestTimeout(value: string): number {
  const parsed = parseInt(value, 10);
  if (isNaN(parsed)) {
    throw new InvalidArgumentError('Request timeout must be a number');
  }
  if (parsed < 1 || parsed > 3600) {
    throw new InvalidArgumentError('Request timeout must be between 1 and 3600 seconds');
  }
  return parsed;
}

function validateProcessingTimeout(value: string): number {
  const parsed = parseInt(value, 10);
  if (isNaN(parsed)) {
    throw new InvalidArgumentError('Processing timeout must be a number');
  }
  if (parsed < 1 || parsed > 1440) {
    throw new InvalidArgumentError('Processing timeout must be between 1 and 1440 minutes (24 hours)');
  }
  return parsed;
}

const program = new Command();

program
  .name('vimeo2bunny')
  .description('CLI tool to migrate videos from Vimeo to Bunny.net Stream')
  .version('1.0.0');

// Config command
program
  .command('config')
  .description('Configure Vimeo and Bunny Stream credentials')
  .action(configCommand);

program
  .command('config:reset')
  .description('Clear all saved configuration')
  .action(configResetCommand);

// List command
program
  .command('list')
  .description('List Vimeo videos and folders')
  .option('-f, --folders', 'List only folders')
  .option('-v, --videos', 'List only videos')
  .action(listCommand);

// Migrate command
program
  .command('migrate')
  .description('Migrate videos from Vimeo to Bunny Stream')
  .option('-l, --library-id <id>', 'Bunny Stream library ID')
  .option('-d, --dry-run', 'Preview migration without making changes')
  .option('-f, --folder <id>', 'Migrate specific Vimeo folder only')
  .option('-c, --concurrency <n>', 'Number of parallel migrations (1-20)', validateConcurrency)
  .option('-r, --resume', 'Resume a previous migration')
  .option('--processing-timeout <minutes>', 'Timeout for Bunny video processing in minutes (1-1440, default: 60)', validateProcessingTimeout)
  .option('--request-timeout <seconds>', 'HTTP request timeout in seconds (1-3600, default: 30)', validateRequestTimeout)
  .option('-v, --verbose', 'Show detailed output including already migrated videos')
  .action(migrateCommand);

// Status command
program
  .command('status')
  .description('Check migration status')
  .action(statusCommand);

// Error handling
program.exitOverride();

async function main(): Promise<void> {
  try {
    await program.parseAsync(process.argv);
  } catch (error) {
    if (error instanceof Error && error.message.includes('commander')) {
      // Commander error (invalid command, etc.) - already handled
      process.exit(1);
    }
    console.error('Error:', error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

main();
