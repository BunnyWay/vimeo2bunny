import axios, { AxiosInstance, AxiosError } from 'axios';
import {
  BunnyVideo,
  BunnyCollection,
  BunnyFetchRequest,
  BunnyVideoUpdateRequest,
  BunnyMetaTag,
  BunnyVideoStatus,
} from '../types';
import { logger } from '../utils/logger';
import { DEFAULT_REQUEST_TIMEOUT, DEFAULT_PROCESSING_TIMEOUT, USER_AGENT } from '../utils/constants';
import { validateBunnyGuid, safeErrorMessage } from '../utils/security';

const BUNNY_VIDEO_API_BASE = 'https://video.bunnycdn.com';

// Security: Rate limit retry constraints
const MAX_RETRY_AFTER_SECONDS = 300; // Cap retry-after at 5 minutes
const MAX_RATE_LIMIT_RETRIES = 5; // Maximum number of rate limit retries

export class BunnyClient {
  private client: AxiosInstance;
  private libraryId: string;
  private requestTimeout: number;
  private processingTimeout: number;
  private rateLimitRetryCount: Map<string, number> = new Map();

  constructor(
    apiKey: string,
    libraryId: string,
    requestTimeout: number = DEFAULT_REQUEST_TIMEOUT,
    processingTimeout: number = DEFAULT_PROCESSING_TIMEOUT
  ) {
    this.libraryId = libraryId;
    this.requestTimeout = requestTimeout;
    this.processingTimeout = processingTimeout;
    this.client = axios.create({
      baseURL: BUNNY_VIDEO_API_BASE,
      timeout: this.requestTimeout,
      headers: {
        AccessKey: apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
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
          throw new Error(`Bunny API request timed out after ${timeoutSecs} seconds`);
        }

        if (error.response?.status === 429) {
          // Track retries per request URL to prevent infinite loops
          const requestKey = error.config?.url || 'unknown';
          const currentRetries = this.rateLimitRetryCount.get(requestKey) || 0;

          if (currentRetries >= MAX_RATE_LIMIT_RETRIES) {
            this.rateLimitRetryCount.delete(requestKey);
            throw new Error(`Bunny API rate limit exceeded after ${MAX_RATE_LIMIT_RETRIES} retries`);
          }

          // Cap retry-after to prevent DoS via malicious headers
          const rawRetryAfter = parseInt(
            error.response.headers['retry-after'] as string,
            10
          ) || 30;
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
      await this.client.get(`/library/${encodeURIComponent(this.libraryId)}`);
      return true;
    } catch (error) {
      if (axios.isAxiosError(error)) {
        if (error.response?.status === 401) {
          throw new Error('Invalid Bunny API key');
        }
        if (error.response?.status === 404) {
          throw new Error('Bunny library not found');
        }
      }
      throw error;
    }
  }

  async getLibraryInfo(): Promise<{ name: string; videoCount: number }> {
    const response = await this.client.get(`/library/${encodeURIComponent(this.libraryId)}`);
    return {
      name: `Library ${this.libraryId}`,
      videoCount: response.data.videoCount || 0,
    };
  }

  async listCollections(): Promise<BunnyCollection[]> {
    const collections: BunnyCollection[] = [];
    let page = 1;
    const perPage = 100;
    let hasMore = true;

    while (hasMore) {
      const response = await this.client.get(
        `/library/${encodeURIComponent(this.libraryId)}/collections`,
        {
          params: { page, itemsPerPage: perPage },
        }
      );

      const items = response.data.items || [];
      collections.push(...items);
      hasMore = items.length === perPage;
      page++;
    }

    return collections;
  }

  async createCollection(name: string): Promise<BunnyCollection> {
    const response = await this.client.post(
      `/library/${encodeURIComponent(this.libraryId)}/collections`,
      { name }
    );
    return response.data;
  }

  async getCollection(collectionId: string): Promise<BunnyCollection | null> {
    // Validate collection ID format to prevent path injection
    if (!validateBunnyGuid(collectionId)) {
      throw new Error('Invalid collection ID format');
    }

    try {
      const response = await this.client.get(
        `/library/${encodeURIComponent(this.libraryId)}/collections/${encodeURIComponent(collectionId)}`
      );
      return response.data;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        return null;
      }
      throw error;
    }
  }

  async findCollectionByName(name: string): Promise<BunnyCollection | null> {
    const collections = await this.listCollections();
    return collections.find((c) => c.name === name) || null;
  }

  async getOrCreateCollection(name: string): Promise<BunnyCollection> {
    const existing = await this.findCollectionByName(name);
    if (existing) {
      logger.debug(`Found existing collection: ${name}`);
      return existing;
    }

    logger.debug(`Creating new collection: ${name}`);
    return this.createCollection(name);
  }

  async fetchVideoFromUrl(
    request: BunnyFetchRequest,
    collectionId?: string
  ): Promise<{ success: boolean; videoId?: string; error?: string }> {
    // Validate collection ID if provided
    if (collectionId && !validateBunnyGuid(collectionId)) {
      return { success: false, error: 'Invalid collection ID format' };
    }

    try {
      const encodedLibraryId = encodeURIComponent(this.libraryId);
      const url = collectionId
        ? `/library/${encodedLibraryId}/videos/fetch?collectionId=${encodeURIComponent(collectionId)}`
        : `/library/${encodedLibraryId}/videos/fetch`;

      const response = await this.client.post(url, {
        url: request.url,
        title: request.title,
        headers: request.headers,
      });

      return {
        success: response.data.success !== false,
        videoId: response.data.id,
      };
    } catch (error) {
      // Filter API error details for user safety
      return {
        success: false,
        error: safeErrorMessage(error, 'Video fetch failed'),
      };
    }
  }

  async getVideo(videoId: string): Promise<BunnyVideo | null> {
    // Validate video ID format to prevent path injection
    if (!validateBunnyGuid(videoId)) {
      throw new Error('Invalid video ID format');
    }

    try {
      const response = await this.client.get(
        `/library/${encodeURIComponent(this.libraryId)}/videos/${encodeURIComponent(videoId)}`
      );
      return response.data;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        return null;
      }
      throw error;
    }
  }

  async updateVideo(
    videoId: string,
    update: BunnyVideoUpdateRequest
  ): Promise<BunnyVideo> {
    // Validate video ID format to prevent path injection
    if (!validateBunnyGuid(videoId)) {
      throw new Error('Invalid video ID format');
    }

    const response = await this.client.post(
      `/library/${encodeURIComponent(this.libraryId)}/videos/${encodeURIComponent(videoId)}`,
      update
    );
    return response.data;
  }

  async setVideoMetadata(
    videoId: string,
    metadata: { description?: string; tags?: string[]; vimeoId?: string }
  ): Promise<void> {
    const metaTags: BunnyMetaTag[] = [];

    // Always include vimeoId first if provided (critical for deduplication)
    if (metadata.vimeoId) {
      metaTags.push({ property: 'vimeoId', value: metadata.vimeoId });
    }

    if (metadata.description) {
      metaTags.push({ property: 'description', value: metadata.description });
    }

    if (metadata.tags && metadata.tags.length > 0) {
      metaTags.push({ property: 'keywords', value: metadata.tags.join(', ') });
    }

    if (metaTags.length > 0) {
      await this.updateVideo(videoId, { metaTags });
    }
  }

  async listVideos(collectionId?: string): Promise<BunnyVideo[]> {
    // Validate collection ID if provided
    if (collectionId && !validateBunnyGuid(collectionId)) {
      throw new Error('Invalid collection ID format');
    }

    const videos: BunnyVideo[] = [];
    let page = 1;
    const perPage = 100;
    let hasMore = true;

    while (hasMore) {
      const params: Record<string, string | number> = {
        page,
        itemsPerPage: perPage,
      };

      if (collectionId) {
        params.collection = collectionId;
      }

      const response = await this.client.get(
        `/library/${encodeURIComponent(this.libraryId)}/videos`,
        { params }
      );

      const items = response.data.items || [];
      videos.push(...items);
      hasMore = items.length === perPage;
      page++;
    }

    return videos;
  }

  buildVimeoIdIndex(videos: BunnyVideo[]): Map<string, BunnyVideo> {
    const index = new Map<string, BunnyVideo>();
    for (const video of videos) {
      const vimeoIdTag = video.metaTags?.find((t) => t.property === 'vimeoId');
      if (vimeoIdTag) {
        index.set(vimeoIdTag.value, video);
      }
    }
    return index;
  }

  async waitForVideoProcessing(
    videoId: string,
    onProgress?: (progress: number, status: BunnyVideoStatus) => void,
    timeoutMs?: number
  ): Promise<{ success: boolean; video?: BunnyVideo; error?: string }> {
    const timeout = timeoutMs ?? this.processingTimeout;
    const startTime = Date.now();
    const pollInterval = 5000; // 5 seconds

    while (Date.now() - startTime < timeout) {
      const video = await this.getVideo(videoId);

      if (!video) {
        return { success: false, error: 'Video not found' };
      }

      if (onProgress) {
        onProgress(video.encodeProgress, video.status);
      }

      switch (video.status) {
        case BunnyVideoStatus.Finished:
          return { success: true, video };
        case BunnyVideoStatus.Error:
          return { success: false, error: 'Video encoding failed', video };
        case BunnyVideoStatus.UploadFailed:
          return { success: false, error: 'Video upload failed', video };
        default:
          // Still processing
          await this.sleep(pollInterval);
      }
    }

    return { success: false, error: 'Processing timeout' };
  }

  getVideoStatusText(status: BunnyVideoStatus): string {
    switch (status) {
      case BunnyVideoStatus.Created:
        return 'Created';
      case BunnyVideoStatus.Uploaded:
        return 'Uploaded';
      case BunnyVideoStatus.Processing:
        return 'Processing';
      case BunnyVideoStatus.Transcoding:
        return 'Transcoding';
      case BunnyVideoStatus.Finished:
        return 'Finished';
      case BunnyVideoStatus.Error:
        return 'Error';
      case BunnyVideoStatus.UploadFailed:
        return 'Upload Failed';
      default:
        return 'Unknown';
    }
  }
}

export function createBunnyClient(
  apiKey: string,
  libraryId: string,
  requestTimeout?: number,
  processingTimeout?: number
): BunnyClient {
  return new BunnyClient(apiKey, libraryId, requestTimeout, processingTimeout);
}
