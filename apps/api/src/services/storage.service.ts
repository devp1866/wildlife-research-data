import { logger } from '../utils/logger';
import { S3Client, HeadBucketCommand, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, ListObjectsV2Command, DeleteObjectsCommand, ListObjectsV2CommandOutput } from '@aws-sdk/client-s3';
import { createPresignedPost, type PresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Upload } from '@aws-sdk/lib-storage';
import dotenv from 'dotenv';
import { PassThrough } from 'stream';
import sharp from 'sharp';
import { redisClient } from './queue.service';

dotenv.config();

/**
 * Uses the standard AWS SDK default credential provider chain (IAM role / IRSA /
 * instance profile / shared credentials / env vars). Static keys are used ONLY
 * when BOTH AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY are explicitly provided
 * (e.g. local MinIO).
 */
const s3Endpoint = process.env.S3_ENDPOINT?.trim() || undefined;
const s3PublicEndpoint =
  process.env.S3_PUBLIC_ENDPOINT?.trim() ||
  (s3Endpoint ? 'http://localhost:9000' : undefined);
const forcePathStyle =
  process.env.S3_FORCE_PATH_STYLE === 'true' || Boolean(s3Endpoint);

const staticCredentials =
  process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
    ? {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
      }
    : undefined;

export const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'us-east-1',
  ...(s3Endpoint ? { endpoint: s3Endpoint, forcePathStyle } : {}),
  ...(staticCredentials ? { credentials: staticCredentials } : {}),
  maxAttempts: 4,
  retryMode: 'adaptive',
});

/**
 * Separate S3 client used ONLY for browser-facing presigned POST URLs when a
 * custom S3 endpoint (e.g. Docker-internal http://minio:9000) is configured so
 * the browser receives S3_PUBLIC_ENDPOINT (e.g. http://localhost:9000).
 */
const presignPostClient =
  s3PublicEndpoint && s3PublicEndpoint !== s3Endpoint && s3Endpoint
    ? new S3Client({
        region: process.env.AWS_REGION || 'us-east-1',
        endpoint: s3PublicEndpoint,
        forcePathStyle: true,
        ...(staticCredentials ? { credentials: staticCredentials } : {}),
        maxAttempts: 4,
        retryMode: 'adaptive',
      })
    : s3Client;

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

export const ALLOWED_MEDIA_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
] as const;

const BUCKET_NAME = process.env.AWS_S3_BUCKET_NAME || '';

/**
 * Creates a presigned POST policy for direct-to-S3 media uploads.
 * Strictly enforces content-length-range <= 50 MB and exact allowed MIME type.
 */
export async function createMediaPresignedPost(
  key: string,
  mimeType: string,
  expiresIn: number = 300
): Promise<PresignedPost> {
  if (!BUCKET_NAME) throw new Error('AWS_S3_BUCKET_NAME is not set');
  if (!(ALLOWED_MEDIA_MIME_TYPES as readonly string[]).includes(mimeType)) {
    throw new Error(`Unsupported MIME type for presigned upload: ${mimeType}`);
  }

  return createPresignedPost(presignPostClient, {
    Bucket: BUCKET_NAME,
    Key: key,
    Conditions: [
      ['content-length-range', 1, MAX_UPLOAD_BYTES],
      ['eq', '$Content-Type', mimeType],
      ['eq', '$key', key],
    ],
    Fields: {
      'Content-Type': mimeType,
    },
    Expires: expiresIn,
  });
}

export const testS3Connection = async () => {
  if (!BUCKET_NAME) throw new Error('AWS_S3_BUCKET_NAME is not set');
  const command = new HeadBucketCommand({ Bucket: BUCKET_NAME });
  await s3Client.send(command);
};

export const uploadObject = async (key: string, buffer: Buffer, mimeType: string): Promise<string> => {
  if (!BUCKET_NAME) throw new Error('AWS_S3_BUCKET_NAME is not set');
  
  const command = new PutObjectCommand({
    Bucket: BUCKET_NAME,
    Key: key,
    Body: buffer,
    ContentType: mimeType,
  });
  
  await s3Client.send(command);
  return key;
};

export const uploadStream = async (key: string, stream: PassThrough, mimeType: string): Promise<string> => {
  if (!BUCKET_NAME) throw new Error('AWS_S3_BUCKET_NAME is not set');

  const upload = new Upload({
    client: s3Client,
    params: {
      Bucket: BUCKET_NAME,
      Key: key,
      Body: stream,
      ContentType: mimeType,
    },
  });

  await upload.done();
  return key;
};

export const getPresignedDownloadUrl = async (key: string, filename?: string, expiresIn: number = 3600): Promise<string> => {
  if (!BUCKET_NAME) throw new Error('AWS_S3_BUCKET_NAME is not set');
  
  const params: any = {
    Bucket: BUCKET_NAME,
    Key: key,
  };
  
  if (filename) {
    params.ResponseContentDisposition = `attachment; filename="${encodeURIComponent(filename)}"`;
  }
  
  const command = new GetObjectCommand(params);
  
  return getSignedUrl(s3Client, command, { expiresIn });
};

export const deleteObject = async (key: string): Promise<void> => {
  if (!BUCKET_NAME) throw new Error('AWS_S3_BUCKET_NAME is not set');
  
  const command = new DeleteObjectCommand({
    Bucket: BUCKET_NAME,
    Key: key,
  });
  
  await s3Client.send(command);
};

export const getObjectBuffer = async (key: string): Promise<Buffer> => {
  if (!BUCKET_NAME) throw new Error('AWS_S3_BUCKET_NAME is not set');

  const command = new GetObjectCommand({
    Bucket: BUCKET_NAME,
    Key: key,
  });

  const response = await s3Client.send(command);
  
  if (!response.Body) {
    throw new Error(`Empty S3 response body for key: ${key}`);
  }

  // Convert the readable stream to a Buffer
  const chunks: Uint8Array[] = [];
  for await (const chunk of response.Body as AsyncIterable<Uint8Array>) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
};

export const deleteFile = async (key: string): Promise<void> => {
  if (!BUCKET_NAME) throw new Error('AWS_S3_BUCKET_NAME is not set');

  const command = new DeleteObjectCommand({
    Bucket: BUCKET_NAME,
    Key: key,
  });

  await s3Client.send(command);

  // Invalidate any cached presigned URLs in Redis
  try {
    await redisClient.del(`s3:url:${key}`, `s3:presigned:${key}:inline`);
  } catch {
    // Non-fatal
  }
};

/**
 * Delete multiple files from S3 in batches of up to 1000 keys.
 */
export const deleteFiles = async (keys: string[]): Promise<void> => {
  if (!BUCKET_NAME || keys.length === 0) return;

  const validKeys = keys.filter(Boolean);
  const batchSize = 1000;

  for (let i = 0; i < validKeys.length; i += batchSize) {
    const chunk = validKeys.slice(i, i + batchSize);
    const command = new DeleteObjectsCommand({
      Bucket: BUCKET_NAME,
      Delete: {
        Objects: chunk.map((Key) => ({ Key })),
        Quiet: true,
      },
    });

    await s3Client.send(command);

    // Invalidate Redis caches for these keys
    try {
      const redisKeys = chunk.flatMap(k => [`s3:url:${k}`, `s3:presigned:${k}:inline`]);
      if (redisKeys.length > 0) {
        await redisClient.del(...redisKeys);
      }
    } catch {
      // Non-fatal
    }
  }
};

/**
 * Permanently delete all objects in S3 matching the project prefix (projects/{projectId}/)
 * Handles pagination for projects with tens of thousands of camera trap images and thumbnails.
 */
export const deleteProjectS3Folder = async (projectId: string): Promise<number> => {
  if (!BUCKET_NAME || !projectId) return 0;

  const prefix = `projects/${projectId}/`;
  let totalDeleted = 0;
  let continuationToken: string | undefined = undefined;

  do {
    const listCommand: ListObjectsV2Command = new ListObjectsV2Command({
      Bucket: BUCKET_NAME,
      Prefix: prefix,
      ContinuationToken: continuationToken,
      MaxKeys: 1000,
    });

    const listRes: ListObjectsV2CommandOutput = await s3Client.send(listCommand);
    const keysToDelete: string[] = (listRes.Contents || [])
      .map((item: { Key?: string }) => item.Key)
      .filter((k: string | undefined): k is string => Boolean(k));

    if (keysToDelete.length > 0) {
      await deleteFiles(keysToDelete);
      totalDeleted += keysToDelete.length;
    }

    continuationToken = listRes.NextContinuationToken;
  } while (continuationToken);

  return totalDeleted;
};

/**
 * Generate a lightweight WebP thumbnail from an image buffer using Sharp.
 * Fits within maxWidth x maxHeight preserving aspect ratio without enlarging.
 */
export const generateThumbnailBuffer = async (
  buffer: Buffer,
  maxWidth: number = 400,
  maxHeight: number = 300,
  quality: number = 80
): Promise<Buffer> => {
  return sharp(buffer)
    .resize(maxWidth, maxHeight, {
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality })
    .toBuffer();
};

/**
 * Returns an S3 presigned URL cached in Redis.
 * Eliminates redundant S3 cryptographic signing overhead across frequent requests.
 */
export const getCachedPresignedDownloadUrl = async (
  key: string,
  filename?: string,
  expiresIn: number = 3600
): Promise<string> => {
  if (!key) return '';
  const cacheKey = `s3:presigned:${key}:${filename || 'inline'}`;

  try {
    const cached = await redisClient.get(cacheKey);
    if (cached) return cached;
  } catch (err) {
    // Redis unavailable/miss, fallback to direct S3 signing
  }

  const url = await getPresignedDownloadUrl(key, filename, expiresIn);

  try {
    const ttl = Math.max(expiresIn - 300, 60); // Cache for 55 minutes if 1hr expiry
    await redisClient.set(cacheKey, url, 'EX', ttl);
  } catch (err) {
    // Non-fatal cache failure
  }

  return url;
};

/**
 * High-performance batch presigned URL resolution with Redis MGET + parallel S3 fallback.
 * Resolves 50-100 keys in ~1-5ms instead of individual sequential requests.
 */
export const getBatchPresignedUrls = async (
  keys: string[],
  expiresIn: number = 3600
): Promise<Record<string, string>> => {
  const results: Record<string, string> = {};
  const validKeys = Array.from(new Set(keys.filter((k): k is string => typeof k === 'string' && k.length > 0)));
  if (validKeys.length === 0) return results;

  const redisKeys = validKeys.map((k) => `s3:presigned:${k}:inline`);
  let cachedValues: (string | null)[] = [];
  try {
    cachedValues = await redisClient.mget(...redisKeys);
  } catch (err) {
    cachedValues = new Array(validKeys.length).fill(null);
  }

  const missingKeys: string[] = [];

  for (let i = 0; i < validKeys.length; i++) {
    const cached = cachedValues[i];
    if (cached) {
      results[validKeys[i]] = cached;
    } else {
      missingKeys.push(validKeys[i]);
    }
  }

  if (missingKeys.length > 0) {
    const signedResults = await Promise.all(
      missingKeys.map(async (key) => {
        try {
          const url = await getPresignedDownloadUrl(key, undefined, expiresIn);
          return { key, url };
        } catch (err) {
          logger.error({ err: err }, `[StorageService] Failed to sign URL for key ${key}:`);
          return { key, url: null };
        }
      })
    );

    try {
      const pipeline = redisClient.pipeline();
      const ttl = Math.max(expiresIn - 300, 60);
      for (const item of signedResults) {
        if (item.url) {
          results[item.key] = item.url;
          pipeline.set(`s3:presigned:${item.key}:inline`, item.url, 'EX', ttl);
        }
      }
      await pipeline.exec();
    } catch (pipelineErr) {
      // Non-fatal
      for (const item of signedResults) {
        if (item.url) results[item.key] = item.url;
      }
    }
  }

  return results;
};
