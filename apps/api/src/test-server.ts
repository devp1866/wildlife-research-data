import express from 'express';
import cors from 'cors';
import globalRoutes from './routes/global.routes';
import projectRoutes from './routes/project.routes';

import { authMiddleware } from './middleware/auth.middleware';

const app = express();
app.use(cors());
app.use(express.json());

app.use('/api', globalRoutes);
app.use('/api/projects/:projectId', authMiddleware, projectRoutes);

const PORT = 3002;
const server = app.listen(PORT, () => {
  console.log(`Test API running on port ${PORT}`);
  // Signal to the test script that it can start
});
