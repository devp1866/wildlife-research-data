import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { supabase } from './db/supabase';
import { testS3Connection } from './services/storage.service';
import { testQueueConnection } from './services/queue.service';

dotenv.config();

const app = express();
const port = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// A temporary route to verify connections (for Phase 0)
app.get('/test-connections', async (req, res) => {
  const results: Record<string, string> = {};
  
  // Test Supabase
  try {
    const { data, error } = await supabase.from('projects').select('id').limit(1);
    results.supabase = error ? `Error: ${error.message}` : 'Connected';
  } catch (err: any) {
    results.supabase = `Error: ${err.message}`;
  }

  // Test S3
  try {
    await testS3Connection();
    results.s3 = 'Connected';
  } catch (err: any) {
    results.s3 = `Error: ${err.message}`;
  }

  // Test BullMQ/Redis
  try {
    await testQueueConnection();
    results.redis = 'Connected';
  } catch (err: any) {
    results.redis = `Error: ${err.message}`;
  }

  res.json(results);
});

app.listen(port, () => {
  console.log(`API Gateway listening at http://localhost:${port}`);
});
