import { S3Client, HeadBucketCommand, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Upload } from '@aws-sdk/lib-storage';
import dotenv from 'dotenv';
import { PassThrough } from 'stream';

dotenv.config();

export const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'us-east-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
  },
});

const BUCKET_NAME = process.env.AWS_S3_BUCKET_NAME || '';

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
};
