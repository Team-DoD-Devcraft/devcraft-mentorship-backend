import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { Request, Response, Router } from 'express';
import { UserModel, type IUser, type UserRole } from '../models/User.js';
import { MentorModel } from '../models/Mentor.js';

const router = Router();

const JWT_SECRET = process.env.JWT_SECRET || 'devcraft-mentorship-auth-secret';

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function signToken(user: IUser): string {
  const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64Url(
    JSON.stringify({
      sub: String(user._id),
      email: user.email,
      role: user.role,
      exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24,
    }),
  );
  const signature = base64Url(
    createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest(),
  );
  return `${header}.${payload}.${signature}`;
}

function verifyToken(token: string): { sub?: string } | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, payload, signature] = parts;
    const expected = base64Url(
      createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest(),
    );
    if (signature !== expected) return null;
    const decoded = JSON.parse(
      Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'),
    );
    if (typeof decoded.exp === 'number' && decoded.exp * 1000 <= Date.now()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function serializeUser(user: IUser) {
  return {
    subject: String(user._id),
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    title: user.title || (user.role === 'mentor' ? 'Software Engineer' : undefined),
    skills: user.skills || [],
  };
}

router.post('/register', async (req: Request, res: Response) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const fullName = String(req.body?.fullName || '').trim();
    const contactNumber = String(req.body?.contactNumber || '').trim();
    const rawRole = String(req.body?.role || 'student').trim().toLowerCase();
    const role: UserRole = rawRole === 'mentor' ? 'mentor' : 'student';
    const title = String(req.body?.title || '').trim() || undefined;
    const skills = Array.isArray(req.body?.skills)
      ? req.body.skills.map((s: unknown) => String(s).trim()).filter(Boolean)
      : typeof req.body?.skills === 'string'
        ? req.body.skills
            .split(',')
            .map((s: string) => s.trim())
            .filter(Boolean)
        : [];

    if (!email || !password || !fullName) {
      res.status(400).json({ error: 'Full name, email, and password are required.' });
      return;
    }

    const existing = await UserModel.findOne({ email });
    if (existing) {
      res.status(409).json({ error: 'An account already uses this email.' });
      return;
    }

    const user = await UserModel.create({
      email,
      fullName,
      contactNumber: contactNumber || undefined,
      passwordHash: hashPassword(password),
      role,
      title,
      skills,
    });

    if (role === 'mentor') {
      await MentorModel.findOneAndUpdate(
        { email },
        {
          $setOnInsert: {
            mentorId: `mentor-${Date.now()}`,
            name: fullName,
            email,
            role: title || 'Software Engineer',
            skills: skills.length > 0 ? skills : ['React', 'MERN', 'Code Review'],
            fee: 2500,
            durationMin: 60,
            description: `${fullName} is a verified DevCraft mentor.`,
            availabilitySlots: ['Mon, 6:00 PM - 7:00 PM', 'Wed, 7:00 PM - 8:00 PM'],
          },
        },
        { upsert: true, new: true },
      );
    }

    res.status(201).json({
      accessToken: signToken(user),
      user: serializeUser(user),
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Registration failed.' });
  }
});

router.post('/login', async (req: Request, res: Response) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    const user = await UserModel.findOne({ email });
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    res.json({
      accessToken: signToken(user),
      user: serializeUser(user),
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed.' });
  }
});

router.post('/refresh', async (req: Request, res: Response) => {
  try {
    const authHeader = req.get('Authorization') || '';
    const headerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const rawToken = String(req.body?.token || headerToken || '').trim();
    const decoded = rawToken ? verifyToken(rawToken) : null;

    if (!decoded?.sub) {
      res.status(401).json({ error: 'Session expired.' });
      return;
    }

    const user = await UserModel.findById(decoded.sub);
    if (!user) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }

    res.json({
      accessToken: signToken(user),
      user: serializeUser(user),
    });
  } catch {
    res.status(401).json({ error: 'Session refresh failed.' });
  }
});

router.post('/logout', (_req: Request, res: Response) => {
  res.sendStatus(204);
});

export default router;
