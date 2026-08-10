"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteFile = exports.getObjectBuffer = exports.deleteObject = exports.getPresignedDownloadUrl = exports.uploadStream = exports.uploadObject = exports.testS3Connection = exports.s3Client = void 0;
const client_s3_1 = require("@aws-sdk/client-s3");
const s3_request_presigner_1 = require("@aws-sdk/s3-request-presigner");
const lib_storage_1 = require("@aws-sdk/lib-storage");
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
exports.s3Client = new client_s3_1.S3Client({
    region: process.env.AWS_REGION || 'us-east-1',
    credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
    },
});
const BUCKET_NAME = process.env.AWS_S3_BUCKET_NAME || '';
const testS3Connection = async () => {
    if (!BUCKET_NAME)
        throw new Error('AWS_S3_BUCKET_NAME is not set');
    const command = new client_s3_1.HeadBucketCommand({ Bucket: BUCKET_NAME });
    await exports.s3Client.send(command);
};
exports.testS3Connection = testS3Connection;
const uploadObject = async (key, buffer, mimeType) => {
    if (!BUCKET_NAME)
        throw new Error('AWS_S3_BUCKET_NAME is not set');
    const command = new client_s3_1.PutObjectCommand({
        Bucket: BUCKET_NAME,
        Key: key,
        Body: buffer,
        ContentType: mimeType,
    });
    await exports.s3Client.send(command);
    return key;
};
exports.uploadObject = uploadObject;
const uploadStream = async (key, stream, mimeType) => {
    if (!BUCKET_NAME)
        throw new Error('AWS_S3_BUCKET_NAME is not set');
    const upload = new lib_storage_1.Upload({
        client: exports.s3Client,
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
exports.uploadStream = uploadStream;
const getPresignedDownloadUrl = async (key, filename, expiresIn = 3600) => {
    if (!BUCKET_NAME)
        throw new Error('AWS_S3_BUCKET_NAME is not set');
    const params = {
        Bucket: BUCKET_NAME,
        Key: key,
    };
    if (filename) {
        params.ResponseContentDisposition = `attachment; filename="${encodeURIComponent(filename)}"`;
    }
    const command = new client_s3_1.GetObjectCommand(params);
    return (0, s3_request_presigner_1.getSignedUrl)(exports.s3Client, command, { expiresIn });
};
exports.getPresignedDownloadUrl = getPresignedDownloadUrl;
const deleteObject = async (key) => {
    if (!BUCKET_NAME)
        throw new Error('AWS_S3_BUCKET_NAME is not set');
    const command = new client_s3_1.DeleteObjectCommand({
        Bucket: BUCKET_NAME,
        Key: key,
    });
    await exports.s3Client.send(command);
};
exports.deleteObject = deleteObject;
const getObjectBuffer = async (key) => {
    if (!BUCKET_NAME)
        throw new Error('AWS_S3_BUCKET_NAME is not set');
    const command = new client_s3_1.GetObjectCommand({
        Bucket: BUCKET_NAME,
        Key: key,
    });
    const response = await exports.s3Client.send(command);
    if (!response.Body) {
        throw new Error(`Empty S3 response body for key: ${key}`);
    }
    // Convert the readable stream to a Buffer
    const chunks = [];
    for await (const chunk of response.Body) {
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
};
exports.getObjectBuffer = getObjectBuffer;
const deleteFile = async (key) => {
    if (!BUCKET_NAME)
        throw new Error('AWS_S3_BUCKET_NAME is not set');
    const command = new client_s3_1.DeleteObjectCommand({
        Bucket: BUCKET_NAME,
        Key: key,
    });
    await exports.s3Client.send(command);
};
exports.deleteFile = deleteFile;
