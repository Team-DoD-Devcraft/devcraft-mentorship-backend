import type { Request, Response } from 'express';
import { isDbConnected } from '../config/db.js';
import { getEnvConfig } from '../config/env.js';

export function getHealth(_req: Request, res: Response): void {
  const env = getEnvConfig();
  res.json({
    status: 'ok',
    service: 'devcraft-mentorship-backend',
    database: isDbConnected() ? 'mongodb' : 'in-memory-fallback',
    aiConfigured: env.aiConfigured,
    payhereConfigured: env.payhereConfigured,
  });
}
