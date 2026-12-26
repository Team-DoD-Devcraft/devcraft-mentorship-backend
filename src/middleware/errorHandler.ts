import type { NextFunction, Request, Response } from 'express';

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status) || 500
      : 500;
  const message =
    err instanceof Error ? err.message : 'Internal server error.';

  res.status(status).json({ error: message });
}
