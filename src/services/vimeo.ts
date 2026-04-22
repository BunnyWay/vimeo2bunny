import axios, { AxiosInstance, AxiosError } from 'axios';
import {
  VimeoVideo,
  VimeoFolder,
  VimeoPaginatedResponse,
  VimeoDownload,
} from '../types';
import { logger } from '../utils/logger';
import { DEFAULT_REQUEST_TIMEOUT, USER_AGENT } from '../utils/constants';
import { validateVimeoId } from '../utils/security';

const VIMEO_API_BASE = 'https://api.vimeo.com';

// Security: Rate limit retry constraints
const MAX_RETRY_AFTER_SECONDS = 300; // Cap retry-after at 5 minutes
const MAX_RATE_LIMIT_RETRIES = 5; // Maximum number of rate limit retries

export class VimeoClient {
  private client: AxiosInstance;
  private requestTimeout: number;
  private rateLimitRetryCount: Map<string, number> = new Map();

  constructor(accessToken: string, requestTimeout: number = DEFAULT_REQUEST_TIMEOUT) {
    this.requestTimeout = requestTimeout;
    this.client = axios.create({
      baseURL: VIMEO_API_BASE,
      timeout: this.requestTimeout,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/vnd.vimeo.*+json;version=3.4',
        'User-Agent': USER_AGENT,
      },
    });

    // Add retry logic for rate limiting and timeout handling
    this.client.interceptors.response.use(
      (response) => response,
      async (error: AxiosError) => {
        // Handle timeout errors
        if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
          const timeoutSecs = Math.round(this.requestTimeout / 1000);
          throw new Error(`Vimeo API request timed out after ${timeoutSecs} seconds`);
        }

        if (error.response?.status === 429) {
          // Track retries per request URL to prevent infinite loops
          const requestKey = error.config?.url || 'unknown';
          const currentRetries = this.rateLimitRetryCount.get(requestKey) || 0;

          if (currentRetries >= MAX_RATE_LIMIT_RETRIES) {
            this.rateLimitRetryCount.delete(requestKey);
            throw new Error(`Vimeo API rate limit exceeded after ${MAX_RATE_LIMIT_RETRIES} retries`);
          }

          // Cap retry-after to prevent DoS via malicious headers
          const rawRetryAfter = parseInt(
            error.response.headers['retry-after'] as string,
            10
          ) || 60;
          const retryAfter = Math.min(Math.max(1, rawRetryAfter), MAX_RETRY_AFTER_SECONDS);

          logger.warn(`Rate limited. Waiting ${retryAfter} seconds (attempt ${currentRetries + 1}/${MAX_RATE_LIMIT_RETRIES})...`);
          this.rateLimitRetryCount.set(requestKey, currentRetries + 1);

          await this.sleep(retryAfter * 1000);
          const result = await this.client.request(error.config!);

          // Clear retry count on success
          this.rateLimitRetryCount.delete(requestKey);
          return result;
        }
        throw error;
      }
    );
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async validateCredentials(): Promise<boolean> {
    try {
      const response = await this.client.get('/me');
      const account = response.data.account;
      logger.debug('Vimeo account type:', account);
      return true;
    } catch (error) {
      if (axios.isAxiosError(error)) {
        if (error.response?.status === 401) {
          throw new Error('Invalid Vimeo access token');
        }
      }
      throw error;
    }
  }

  async getAccountInfo(): Promise<{
    name: string;
    account: string;
    hasDownloadAccess: boolean;
  }> {
    const response = await this.client.get('/me');
    const data = response.data;

    // Standard, Advanced, Pro, Plus, Premium, Business, etc. have download access
    const premiumAccounts = ['standard', 'advanced', 'pro', 'plus', 'premium', 'business', 'live_premium', 'producer'];
    const hasDownloadAccess = premiumAccounts.includes(data.account?.toLowerCase() || '');

    return {
      name: data.name,
      account: data.account,
      hasDownloadAccess,
    };
  }

  async listFolders(): Promise<VimeoFolder[]> {
    const folders: VimeoFolder[] = [];
    let nextPage: string | null = '/me/projects?per_page=100';

    while (nextPage !== null) {
      const response: { data: VimeoPaginatedResponse<VimeoFolder> } =
        await this.client.get(nextPage);
      folders.push(...response.data.data);
      nextPage = response.data.paging.next;
    }

    return folders;
  }

  async listVideos(folderId?: string): Promise<VimeoVideo[]> {
    // Validate folder ID if provided (prevent path traversal)
    if (folderId && !validateVimeoId(folderId)) {
      throw new Error('Invalid Vimeo folder ID format');
    }

    const videos: VimeoVideo[] = [];
    let nextPage: string | null = folderId
      ? `/me/projects/${encodeURIComponent(folderId)}/videos?per_page=100&fields=uri,name,description,duration,width,height,created_time,modified_time,privacy,pictures,download,tags`
      : '/me/videos?per_page=100&fields=uri,name,description,duration,width,height,created_time,modified_time,privacy,pictures,download,tags';

    while (nextPage !== null) {
      const response: { data: VimeoPaginatedResponse<VimeoVideo> } =
        await this.client.get(nextPage);
      videos.push(...response.data.data);
      nextPage = response.data.paging.next;
    }

    return videos;
  }

  async getVideo(videoId: string): Promise<VimeoVideo> {
    // Remove leading slash if present
    const id = videoId.replace(/^\/videos\//, '');

    // Validate video ID format (prevent path traversal)
    if (!validateVimeoId(id)) {
      throw new Error('Invalid Vimeo video ID format');
    }

    const response = await this.client.get<VimeoVideo>(
      `/videos/${encodeURIComponent(id)}?fields=uri,name,description,duration,width,height,created_time,modified_time,privacy,pictures,download,files,tags`
    );
    return response.data;
  }

  async getVideoDownloadLink(videoId: string): Promise<VimeoDownload | null> {
    try {
      const video = await this.getVideo(videoId);

      // Prefer download links (higher quality, but expire in 24h)
      if (video.download && video.download.length > 0) {
        // Sort by quality/size to get the best quality
        const sorted = [...video.download].sort((a, b) => {
          // Prefer source quality
          if (a.quality === 'source') return -1;
          if (b.quality === 'source') return 1;
          // Then by resolution
          return (b.height || 0) - (a.height || 0);
        });
        return sorted[0];
      }

      // Fallback to files array (streaming URLs, may not work for all use cases)
      if (video.files && video.files.length > 0) {
        const sorted = [...video.files].sort((a, b) => {
          return (b.height || 0) - (a.height || 0);
        });
        return {
          quality: sorted[0].quality,
          type: sorted[0].type,
          width: sorted[0].width,
          height: sorted[0].height,
          link: sorted[0].link,
          size: sorted[0].size,
          expires: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), // Files don't expire but set a placeholder
        };
      }

      return null;
    } catch (error) {
      logger.error(`Failed to get download link for video ${videoId}:`, error);
      return null;
    }
  }

  async listVideosInFolder(folderId: string): Promise<VimeoVideo[]> {
    return this.listVideos(folderId);
  }

  async getAllVideosWithFolders(): Promise<{
    folders: VimeoFolder[];
    videos: Map<string, VimeoVideo[]>;
    uncategorizedVideos: VimeoVideo[];
  }> {
    // Get all folders
    const folders = await this.listFolders();
    logger.debug(`Found ${folders.length} folders`);

    // Get videos in each folder
    const videos = new Map<string, VimeoVideo[]>();
    const allFolderVideoIds = new Set<string>();

    for (const folder of folders) {
      const folderId = this.extractIdFromUri(folder.uri);
      const folderVideos = await this.listVideosInFolder(folderId);
      videos.set(folderId, folderVideos);
      folderVideos.forEach((v) => allFolderVideoIds.add(v.uri));
      logger.debug(`Folder "${folder.name}": ${folderVideos.length} videos`);
    }

    // Get all videos and find uncategorized ones
    const allVideos = await this.listVideos();
    const uncategorizedVideos = allVideos.filter(
      (v) => !allFolderVideoIds.has(v.uri)
    );

    return {
      folders,
      videos,
      uncategorizedVideos,
    };
  }

  extractIdFromUri(uri: string): string {
    const parts = uri.split('/');
    return parts[parts.length - 1];
  }

  extractVideoIdFromUri(uri: string): string {
    // /videos/123456789 -> 123456789
    return uri.replace(/^\/videos\//, '');
  }
}

export function createVimeoClient(accessToken: string, requestTimeout?: number): VimeoClient {
  return new VimeoClient(accessToken, requestTimeout);
}
