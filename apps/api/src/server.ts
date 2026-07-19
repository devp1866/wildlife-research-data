import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { supabase } from './db/supabase';
import { testS3Connection } from './services/storage.service';
import { testQueueConnection } from './services/queue.service';
import { errorMiddleware } from './middleware/error.middleware';
import { authMiddleware } from './middleware/auth.middleware';
import { requireProjectRole } from './middleware/rbac.middleware';
import projectRoutes from './routes/project.routes';
import globalRoutes from './routes/global.routes';
import { startDetectWorker } from './jobs/detect-species.worker';

dotenv.config();

const app = express();
const port = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

// Public routes
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/test-connections', async (req, res) => {
  const results: Record<string, string> = {};
  
  try {
    const { data, error } = await supabase.from('projects').select('id').limit(1);
    results.supabase = error ? `Error: ${error.message}` : 'Connected';
  } catch (err: any) {
    results.supabase = `Error: ${err.message}`;
  }

  try {
    await testS3Connection();
    results.s3 = 'Connected';
  } catch (err: any) {
    results.s3 = `Error: ${err.message}`;
  }

  try {
    await testQueueConnection();
    results.redis = 'Connected';
  } catch (err: any) {
    results.redis = `Error: ${err.message}`;
  }

  res.json(results);
});

// Protected routes (apply auth middleware to everything below)
app.use('/api', authMiddleware);

// Test Route for RBAC (Phase 1 Manual Test)
// Requires the user to have at least 'viewer' role on the project
app.get('/api/projects/:projectId/data', 
  requireProjectRole(['admin', 'project_lead', 'researcher', 'viewer']),
  (req, res) => {
    res.json({
      message: 'Access granted to project data',
      projectId: req.params.projectId
    });
  }
);

// Phase 2 Routes
app.use('/api', globalRoutes);
app.use('/api/projects/:projectId', projectRoutes);

// Centralized error handler MUST be the last middleware
app.use(errorMiddleware);

app.listen(port, () => {
  console.log(`API Gateway listening at http://localhost:${port}`);
  // Start the ML detection worker alongside the server
  startDetectWorker();
});
