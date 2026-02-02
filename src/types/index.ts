// Vimeo Types
export interface VimeoVideo {
  uri: string;
  name: string;
  description: string | null;
  duration: number;
  width: number;
  height: number;
  created_time: string;
  modified_time: string;
  privacy: {
    view: string;
    download: string;
  };
  pictures: {
    sizes: Array<{
      width: number;
      height: number;
      link: string;
    }>;
  };
  files?: VimeoFile[];
  download?: VimeoDownload[];
  tags: Array<{ name: string }>;
  metadata?: {
    connections?: {
      folders?: {
        uri: string;
      };
    };
  };
}

export interface VimeoFile {
  quality: string;
  type: string;
  width: number;
  height: number;
  link: string;
  size: number;
}

export interface VimeoDownload {
  quality: string;
  type: string;
  width: number;
  height: number;
  link: string;
  size: number;
  expires: string;
}

export interface VimeoFolder {
  uri: string;
  name: string;
  created_time: string;
  modified_time: string;
  metadata: {
    connections: {
      videos: {
        uri: string;
        total: number;
      };
    };
  };
}

export interface VimeoPaginatedResponse<T> {
  total: number;
  page: number;
  per_page: number;
  paging: {
    next: string | null;
    previous: string | null;
    first: string;
    last: string;
  };
  data: T[];
}

// Bunny Types
export interface BunnyVideo {
  videoLibraryId: number;
  guid: string;
  title: string;
  dateUploaded: string;
  views: number;
  isPublic: boolean;
  length: number;
  status: number;
  framerate: number;
  width: number;
  height: number;
  availableResolutions: string;
  thumbnailCount: number;
  encodeProgress: number;
  storageSize: number;
  captions: BunnyCaption[];
  hasMP4Fallback: boolean;
  collectionId: string;
  thumbnailFileName: string;
  averageWatchTime: number;
  totalWatchTime: number;
  category: string;
  chapters: BunnyChapter[];
  moments: BunnyMoment[];
  metaTags: BunnyMetaTag[];
}

export interface BunnyCaption {
  srclang: string;
  label: string;
}

export interface BunnyChapter {
  title: string;
  start: number;
  end: number;
}

export interface BunnyMoment {
  label: string;
  timestamp: number;
}

export interface BunnyMetaTag {
  property: string;
  value: string;
}

export interface BunnyCollection {
  videoLibraryId: number;
  guid: string;
  name: string;
  videoCount: number;
  totalSize: number;
  previewVideoIds: string;
}

export interface BunnyFetchRequest {
  url: string;
  title?: string;
  headers?: Record<string, string>;
}

export interface BunnyVideoUpdateRequest {
  title?: string;
  collectionId?: string;
  metaTags?: BunnyMetaTag[];
}

// Bunny Video Status Codes
export enum BunnyVideoStatus {
  Created = 0,
  Uploaded = 1,
  Processing = 2,
  Transcoding = 3,
  Finished = 4,
  Error = 5,
  UploadFailed = 6,
}

// Migration Types
export interface MigrationState {
  id: string;
  startedAt: string;
  updatedAt: string;
  bunnyLibraryId: string;
  folderMappings: FolderMapping[];
  videoMigrations: VideoMigration[];
  status: 'in_progress' | 'completed' | 'failed' | 'paused';
}

export interface FolderMapping {
  vimeoFolderId: string;
  vimeoFolderName: string;
  bunnyCollectionId: string;
  bunnyCollectionName: string;
}

export interface VideoMigration {
  vimeoVideoId: string;
  vimeoVideoName: string;
  vimeoFolderId: string | null;
  bunnyVideoId: string | null;
  bunnyCollectionId: string | null;
  status: VideoMigrationStatus;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
  encodeProgress: number;
}

export type VideoMigrationStatus =
  | 'pending'
  | 'fetching'
  | 'processing'
  | 'completed'
  | 'failed';

// Config Types
export interface AppConfig {
  vimeo: {
    accessToken: string;
  };
  bunny: {
    libraryApiKey: string;
    libraryId: string;
  };
}

// CLI Types
export interface MigrateOptions {
  libraryId?: string;
  dryRun?: boolean;
  folder?: string;
  concurrency?: number;
  resume?: boolean;
  processingTimeout?: number; // in minutes
  requestTimeout?: number; // in seconds
  verbose?: boolean;
}

export interface ListOptions {
  folders?: boolean;
  videos?: boolean;
}
