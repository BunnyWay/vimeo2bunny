import cliProgress from 'cli-progress';
import ora, { Ora } from 'ora';
import chalk from 'chalk';

export function createProgressBar(
  total: number,
  label = 'Progress'
): cliProgress.SingleBar {
  const bar = new cliProgress.SingleBar(
    {
      format: `${label} |${chalk.cyan('{bar}')}| {percentage}% | {value}/{total} | {status}`,
      barCompleteChar: '\u2588',
      barIncompleteChar: '\u2591',
      hideCursor: true,
      clearOnComplete: false,
    },
    cliProgress.Presets.shades_classic
  );

  bar.start(total, 0, { status: 'Starting...' });
  return bar;
}

export function createMultiBar(): cliProgress.MultiBar {
  return new cliProgress.MultiBar(
    {
      format: '{label} |{bar}| {percentage}% | {value}/{total}',
      barCompleteChar: '\u2588',
      barIncompleteChar: '\u2591',
      hideCursor: true,
      clearOnComplete: false,
    },
    cliProgress.Presets.shades_classic
  );
}

export function createSpinner(text: string): Ora {
  return ora({
    text,
    spinner: 'dots',
  });
}

export interface ProgressTracker {
  total: number;
  completed: number;
  failed: number;
  processing: number;
  pending: number;
}

export function createProgressTracker(total: number): ProgressTracker {
  return {
    total,
    completed: 0,
    failed: 0,
    processing: 0,
    pending: total,
  };
}

export function renderMigrationProgress(
  folders: Array<{
    name: string;
    videos: Array<{
      name: string;
      status: 'pending' | 'processing' | 'completed' | 'failed';
      progress?: number;
      error?: string;
    }>;
  }>
): void {
  console.log();
  console.log(chalk.bold('Migration Progress:'));
  console.log();

  folders.forEach((folder, folderIdx) => {
    const isLastFolder = folderIdx === folders.length - 1;
    const folderPrefix = isLastFolder ? '└─' : '├─';
    const completedCount = folder.videos.filter(
      (v) => v.status === 'completed'
    ).length;
    const totalCount = folder.videos.length;

    console.log(
      `${folderPrefix} ${chalk.bold(folder.name)} (${completedCount}/${totalCount} videos)`
    );

    folder.videos.forEach((video, videoIdx) => {
      const isLastVideo = videoIdx === folder.videos.length - 1;
      const linePrefix = isLastFolder ? '   ' : '│  ';
      const videoConnector = isLastVideo ? '└─' : '├─';

      let statusIcon: string;
      let statusSuffix = '';

      switch (video.status) {
        case 'completed':
          statusIcon = chalk.green('✓');
          break;
        case 'processing':
          statusIcon = chalk.yellow('⟳');
          if (video.progress !== undefined) {
            statusSuffix = chalk.gray(` (processing ${video.progress}%)`);
          }
          break;
        case 'pending':
          statusIcon = chalk.gray('○');
          statusSuffix = chalk.gray(' (pending)');
          break;
        case 'failed':
          statusIcon = chalk.red('✗');
          statusSuffix = chalk.red(` (failed: ${video.error || 'unknown error'})`);
          break;
        default:
          statusIcon = chalk.gray('?');
      }

      console.log(`${linePrefix}${videoConnector} ${statusIcon} ${video.name}${statusSuffix}`);
    });
  });

  console.log();
}

export function renderSummary(
  tracker: ProgressTracker,
  startTime: Date
): void {
  const elapsed = (Date.now() - startTime.getTime()) / 1000;
  const minutes = Math.floor(elapsed / 60);
  const seconds = Math.floor(elapsed % 60);

  console.log();
  console.log(chalk.bold('Migration Summary'));
  console.log('─'.repeat(40));
  console.log(`Total videos:     ${tracker.total}`);
  console.log(`${chalk.green('Completed:')}        ${tracker.completed}`);
  console.log(`${chalk.red('Failed:')}           ${tracker.failed}`);
  console.log(`${chalk.yellow('Processing:')}       ${tracker.processing}`);
  console.log(`${chalk.gray('Pending:')}          ${tracker.pending}`);
  console.log('─'.repeat(40));
  console.log(`Time elapsed:     ${minutes}m ${seconds}s`);
  console.log();
}
