import express from 'express';
import cors from 'cors';
import { getEnvConfig } from './config/env.js';
import { getHealth } from './controllers/healthController.js';
import { errorHandler } from './middleware/errorHandler.js';
import { requestLogger } from './middleware/requestLogger.js';
import mentorshipRoutes from './routes/mentorshipRoutes.js';
import aiWalletRoutes from './routes/aiWalletRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import authRoutes from './routes/authRoutes.js';

export function createApp() {
  const app = express();
  const { allowedOrigins } = getEnvConfig();

  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    }),
  );
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(requestLogger);

  app.get('/api/health', getHealth);
  app.use('/api/auth', authRoutes);
  app.use('/api', mentorshipRoutes);
  app.use('/api', aiWalletRoutes);
  app.use('/api', paymentRoutes);

  app.use(errorHandler);

  return app;
}
