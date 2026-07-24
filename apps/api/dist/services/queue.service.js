"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.testQueueConnection = exports.detectQueue = void 0;
const bull_1 = __importDefault(require("bull"));
const dotenv_1 = __importDefault(require("dotenv"));
const ioredis_1 = __importDefault(require("ioredis"));
dotenv_1.default.config();
const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
// Setup connection for ping/health check if needed
const connection = new ioredis_1.default(redisUrl, {
    maxRetriesPerRequest: null,
});
connection.on('error', (err) => {
    console.warn('[Redis] Connection warning:', err.message);
});
exports.detectQueue = new bull_1.default('detect-species', redisUrl);
const testQueueConnection = async () => {
    await connection.ping();
};
exports.testQueueConnection = testQueueConnection;
