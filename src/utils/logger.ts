import chalk from 'chalk';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

let currentLogLevel: LogLevel = 'info';

const levelPriority: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

export function setLogLevel(level: LogLevel): void {
  currentLogLevel = level;
}

function shouldLog(level: LogLevel): boolean {
  return levelPriority[level] >= levelPriority[currentLogLevel];
}

export const logger = {
  debug(message: string, ...args: unknown[]): void {
    if (shouldLog('debug')) {
      console.log(chalk.gray(`[DEBUG] ${message}`), ...args);
    }
  },

  info(message: string, ...args: unknown[]): void {
    if (shouldLog('info')) {
      console.log(chalk.blue('ℹ'), message, ...args);
    }
  },

  success(message: string, ...args: unknown[]): void {
    if (shouldLog('info')) {
      console.log(chalk.green('✓'), message, ...args);
    }
  },

  warn(message: string, ...args: unknown[]): void {
    if (shouldLog('warn')) {
      console.log(chalk.yellow('⚠'), message, ...args);
    }
  },

  error(message: string, ...args: unknown[]): void {
    if (shouldLog('error')) {
      console.error(chalk.red('✗'), message, ...args);
    }
  },

  newline(): void {
    console.log();
  },

  header(title: string): void {
    console.log();
    console.log(chalk.bold.underline(title));
    console.log();
  },

  table(data: Record<string, string | number | boolean | null | undefined>[]): void {
    if (data.length === 0) return;

    const keys = Object.keys(data[0]);
    const colWidths: Record<string, number> = {};

    // Calculate column widths
    keys.forEach((key) => {
      colWidths[key] = Math.max(
        key.length,
        ...data.map((row) => String(row[key] ?? '').length)
      );
    });

    // Header
    const headerRow = keys.map((key) => key.padEnd(colWidths[key])).join(' | ');
    console.log(chalk.bold(headerRow));
    console.log(keys.map((key) => '-'.repeat(colWidths[key])).join('-+-'));

    // Data rows
    data.forEach((row) => {
      const rowStr = keys
        .map((key) => String(row[key] ?? '').padEnd(colWidths[key]))
        .join(' | ');
      console.log(rowStr);
    });
  },

  list(items: string[], indent = 0): void {
    const prefix = ' '.repeat(indent);
    items.forEach((item) => {
      console.log(`${prefix}• ${item}`);
    });
  },

  tree(
    items: Array<{
      name: string;
      children?: Array<{ name: string; status?: string }>;
    }>
  ): void {
    items.forEach((item, idx) => {
      const isLast = idx === items.length - 1;
      const prefix = isLast ? '└─' : '├─';
      console.log(`${prefix} ${chalk.bold(item.name)}`);

      if (item.children) {
        item.children.forEach((child, childIdx) => {
          const childIsLast = childIdx === item.children!.length - 1;
          const childPrefix = isLast ? '   ' : '│  ';
          const childConnector = childIsLast ? '└─' : '├─';
          const statusIcon = getStatusIcon(child.status);
          console.log(`${childPrefix}${childConnector} ${statusIcon} ${child.name}`);
        });
      }
    });
  },
};

function getStatusIcon(status?: string): string {
  switch (status) {
    case 'completed':
      return chalk.green('✓');
    case 'processing':
      return chalk.yellow('⟳');
    case 'pending':
      return chalk.gray('○');
    case 'failed':
      return chalk.red('✗');
    default:
      return '';
  }
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

export function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  if (hours > 0) {
    return `${hours}h ${minutes}m ${secs}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${secs}s`;
  }
  return `${secs}s`;
}
