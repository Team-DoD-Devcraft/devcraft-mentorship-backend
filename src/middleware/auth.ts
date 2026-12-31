import type { NextFunction, Request, Response } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';

export type AuthRole = 'student' | 'mentor' | 'admin';

export interface CentralAuthClaims {
  sub: string;
  roles: AuthRole[];
  scope: string;
  username?: string;
  email?: string;
  fullName?: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: CentralAuthClaims;
    }
  }
}

const VALID_ROLES = new Set<string>(['student', 'mentor', 'admin']);
const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function getJwks(jwksUrl: string) {
  let cached = jwksCache.get(jwksUrl);
  if (!cached) {
    cached = createRemoteJWKSet(new URL(jwksUrl));
    jwksCache.set(jwksUrl, cached);
  }
  return cached;
}

function parseRoles(rawRoles: unknown, legacyRole: unknown): AuthRole[] {
  if (Array.isArray(rawRoles)) {
    return rawRoles.filter(
      (r): r is AuthRole => typeof r === 'string' && VALID_ROLES.has(r),
    );
  }
  if (typeof legacyRole === 'string' && VALID_ROLES.has(legacyRole)) {
    return [legacyRole as AuthRole];
  }
  return [];
}

export async function authenticateCentralAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const jwksUrl = (process.env.AUTH_JWKS_URL || '').trim();
  const issuer = (process.env.AUTH_ISSUER || '').trim();
  const audience = (process.env.AUTH_AUDIENCE || '').trim();

  if (!jwksUrl || !issuer || !audience) {
    res.status(503).json({
      error: 'Central Auth verification is not configured on mentorship-backend.',
    });
    return;
  }

  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();

  if (!token) {
    res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
    return;
  }

  try {
    const { payload } = await jwtVerify(token, getJwks(jwksUrl), {
      issuer,
      audience,
      algorithms: ['RS256'],
    });

    const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
    if (!sub) {
      res.status(401).json({ error: 'Invalid access token: missing subject.' });
      return;
    }

    const roles = parseRoles(payload.roles, payload.role);
    const scope = typeof payload.scope === 'string' ? payload.scope : '';
    const username =
      typeof payload.username === 'string' ? payload.username.trim() : undefined;
    const email =
      typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : undefined;
    const fullName =
      typeof payload.fullName === 'string' ? payload.fullName.trim() : undefined;

    req.auth = {
      sub,
      roles,
      scope,
      username,
      email,
      fullName,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired Central Auth access token.' });
  }
}

export function requireRole(...allowedRoles: AuthRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const authorized = req.auth.roles.some((r) => allowedRoles.includes(r));
    if (!authorized) {
      res.status(403).json({
        error: `Forbidden: requires one of [${allowedRoles.join(', ')}] role(s).`,
      });
      return;
    }
    next();
  };
}
