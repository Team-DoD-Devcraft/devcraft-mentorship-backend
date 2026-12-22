import express, { Request, Response } from 'express';
import cors from 'cors';
import mentorshipRoutes from './routes/mentorshipRoutes.js';

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: process.env.CLIENT_URL || 'http://localhost:5173',
    })
  );
  app.use(express.json());

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'devcraft-mentorship-backend',
    });
  });

  app.use('/api', mentorshipRoutes);
  return app;
}
