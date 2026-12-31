import { Router, Request, Response } from 'express';
import { isDbConnected } from '../config/db.js';
import { authenticateCentralAuth, requireRole } from '../middleware/auth.js';
import { MentorModel } from '../models/Mentor.js';
import { SessionModel, type SessionStatus } from '../models/Session.js';
import {
  UserRewardModel,
  calculateDiscountPctForRank,
} from '../models/Reward.js';
import {
  mentors as mockMentors,
  sessions as mockSessions,
  rewardSummary as mockRewards,
  Session,
} from '../data/mockData.js';

const router = Router();
const DEFAULT_SLOTS: string[] = [];

function parseTimeMinutes(raw: string): number | null {
  const trimmed = raw.trim();
  const amPm = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (amPm) {
    let hour = Number(amPm[1]);
    const minute = Number(amPm[2]);
    const period = amPm[3].toUpperCase();
    if (period === 'PM' && hour !== 12) hour += 12;
    if (period === 'AM' && hour === 12) hour = 0;
    return hour * 60 + minute;
  }
  const h24 = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (h24) {
    return Number(h24[1]) * 60 + Number(h24[2]);
  }
  return null;
}

function isSessionPast(dateStr: string, timeStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;

  const now = new Date();
  const colomboDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

  if (dateStr < colomboDate) return true;
  if (dateStr > colomboDate) return false;

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const nowMinutes = hour * 60 + minute;

  const sepMatch = timeStr.match(/[,·|]/);
  const timePart =
    sepMatch && sepMatch.index !== undefined
      ? timeStr.slice(sepMatch.index + 1).trim()
      : timeStr.trim();
  const rangeParts = timePart.split('-').map((p) => p.trim());
  const endTarget = rangeParts.length === 2 ? rangeParts[1] : rangeParts[0];
  const endMinutes = parseTimeMinutes(endTarget);

  return endMinutes !== null && nowMinutes >= endMinutes;
}

function resolveServices(m: {
  fee: number;
  durationMin: number;
  services?: Array<{
    id: string;
    name: string;
    description?: string;
    durationMin: number;
    priceLkr: number;
    isPrimary?: boolean;
  }>;
}) {
  if (Array.isArray(m.services) && m.services.length > 0) {
    return m.services;
  }
  return [
    {
      id: 'primary-1on1',
      name: '1:1 Mentoring',
      description: 'Personal guidance and problem solving',
      durationMin: m.durationMin || 60,
      priceLkr: m.fee ?? 2500,
      isPrimary: true,
    },
  ];
}

// GET /api/mentors?search=...
router.get('/mentors', async (req: Request, res: Response) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase();

    const allMentors = isDbConnected()
      ? (await MentorModel.find().lean()).map((m) => ({
          id: m.mentorId,
          name: m.name,
          role: m.role,
          skills: m.skills,
          fee: m.fee,
          durationMin: m.durationMin,
          description: m.description,
          availabilitySlots: m.availabilitySlots ?? DEFAULT_SLOTS,
          services: resolveServices(m),
        }))
      : mockMentors.map((m) => ({
          ...m,
          availabilitySlots: Array.isArray(m.availabilitySlots)
            ? m.availabilitySlots
            : DEFAULT_SLOTS,
        }));

    if (!search) {
      return res.json({ mentors: allMentors });
    }

    const filtered = allMentors.filter((mentor) =>
      [mentor.name, mentor.role, ...mentor.skills]
        .join(' ')
        .toLowerCase()
        .includes(search),
    );

    return res.json({ mentors: filtered });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load mentors.',
    });
  }
});

// GET or POST /api/mentors/profile & /api/mentors/me — find or create the logged-in mentor's own profile bound to JWT sub
async function handleMyMentorProfile(req: Request, res: Response) {
  try {
    const sub = req.auth!.sub;
    const email = (
      req.auth!.email ||
      String(req.body?.email ?? req.query.email ?? '')
    )
      .trim()
      .toLowerCase();
    const name = (
      req.auth!.fullName ||
      req.auth!.username ||
      String(req.body?.name ?? req.query.name ?? '')
    ).trim();
    const role =
      String(req.body?.role ?? req.query.role ?? '').trim() || 'Software Mentor';
    const rawSkills = req.body?.skills ?? req.query.skills;
    const skills: string[] = Array.isArray(rawSkills)
      ? rawSkills.map((s) => String(s).trim()).filter(Boolean)
      : typeof rawSkills === 'string' && rawSkills.trim()
        ? rawSkills.split(',').map((s) => s.trim()).filter(Boolean)
        : ['JavaScript', 'React', 'Node.js'];

    if (isDbConnected()) {
      // 1. Always look up by immutable Central Auth subject first
      let m = await MentorModel.findOne({ authSubject: sub }).lean();

      // 2. Safe one-time linking for legacy unlinked mentor profiles
      if (!m && email) {
        const legacy = await MentorModel.findOne({ email });
        if (legacy) {
          if (legacy.authSubject && legacy.authSubject !== sub) {
            return res.status(403).json({
              error: 'Forbidden: This mentor profile belongs to another Central Auth account.',
            });
          }
          if (!legacy.authSubject) {
            legacy.authSubject = sub;
            await legacy.save();
          }
          m = legacy.toObject();
        }
      }

      if (!m) {
        const mentorId = `mentor-${Date.now()}`;
        const created = await MentorModel.create({
          mentorId,
          authSubject: sub,
          name: name || (email ? email.split('@')[0] : 'DevCraft Mentor'),
          email: email || undefined,
          role,
          skills,
          fee: 2500,
          durationMin: 45,
          description: `1:1 mentorship sessions with ${name || (email ? email.split('@')[0] : 'DevCraft Mentor')}.`,
          availabilitySlots: [...DEFAULT_SLOTS],
        });
        m = created.toObject();
      }
      return res.json({
        mentor: {
          id: m.mentorId,
          name: m.name,
          role: m.role,
          skills: m.skills,
          fee: m.fee,
          durationMin: m.durationMin,
          description: m.description,
          availabilitySlots: Array.isArray(m.availabilitySlots)
            ? m.availabilitySlots
            : DEFAULT_SLOTS,
          services: resolveServices(m),
        },
      });
    }

    let m = mockMentors.find(
      (item) =>
        (email && item.email?.toLowerCase() === email) ||
        (name && item.name.toLowerCase() === name.split(/\s+/)[0].toLowerCase()),
    );
    if (!m) {
      m = {
        id: `mentor-${Date.now()}`,
        name: name || (email ? email.split('@')[0] : 'DevCraft Mentor'),
        email: email || undefined,
        role,
        skills,
        fee: 2500,
        durationMin: 45,
        description: `1:1 mentorship sessions with ${name || (email ? email.split('@')[0] : 'DevCraft Mentor')}.`,
        availabilitySlots: [...DEFAULT_SLOTS],
      };
      mockMentors.push(m);
    }

    return res.json({
      mentor: {
        id: m.id,
        name: m.name,
        role: m.role,
        skills: m.skills,
        fee: m.fee,
        durationMin: m.durationMin,
        description: m.description,
        availabilitySlots: Array.isArray(m.availabilitySlots)
          ? m.availabilitySlots
          : DEFAULT_SLOTS,
      },
    });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load mentor profile.',
    });
  }
}

router.all(
  '/mentors/profile',
  authenticateCentralAuth,
  requireRole('mentor'),
  handleMyMentorProfile,
);

router.get(
  '/mentors/me',
  authenticateCentralAuth,
  requireRole('mentor'),
  handleMyMentorProfile,
);

// GET /api/mentors/:mentorId
router.get('/mentors/:mentorId', async (req: Request, res: Response) => {
  try {
    const { mentorId } = req.params;

    if (isDbConnected()) {
      const m = await MentorModel.findOne({ mentorId }).lean();
      if (!m) {
        return res.status(404).json({ error: 'Mentor not found.' });
      }
      return res.json({
        mentor: {
          id: m.mentorId,
          name: m.name,
          role: m.role,
          skills: m.skills,
          fee: m.fee,
          durationMin: m.durationMin,
          description: m.description,
          availabilitySlots: Array.isArray(m.availabilitySlots)
            ? m.availabilitySlots
            : DEFAULT_SLOTS,
          services: resolveServices(m),
        },
      });
    }

    const m = mockMentors.find((item) => item.id === mentorId);
    if (!m) {
      return res.status(404).json({ error: 'Mentor not found.' });
    }
    return res.json({
      mentor: {
        id: m.id,
        name: m.name,
        role: m.role,
        skills: m.skills,
        fee: m.fee,
        durationMin: m.durationMin,
        description: m.description,
        availabilitySlots: Array.isArray(m.availabilitySlots)
          ? m.availabilitySlots
          : DEFAULT_SLOTS,
      },
    });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load mentor.',
    });
  }
});

// GET /api/mentors/:mentorId/availability?date=YYYY-MM-DD
router.get('/mentors/:mentorId/availability', async (req: Request, res: Response) => {
  try {
    const { mentorId } = req.params;
    const date = String(req.query.date || '').trim();

    if (!date) {
      return res.status(400).json({ error: 'date query parameter is required.' });
    }

    let slots = DEFAULT_SLOTS;
    let bookedTimes: string[] = [];

    if (isDbConnected()) {
      const mentor = await MentorModel.findOne({ mentorId }).lean();
      if (!mentor) {
        return res.status(404).json({ error: 'Mentor not found.' });
      }
      slots = Array.isArray(mentor.availabilitySlots)
        ? mentor.availabilitySlots
        : DEFAULT_SLOTS;

      const existing = await SessionModel.find({
        mentorId,
        date,
        status: { $ne: 'Cancelled' },
      }).lean();
      bookedTimes = existing.map((s) => s.time);
    } else {
      const mentor = mockMentors.find((m) => m.id === mentorId);
      if (!mentor) {
        return res.status(404).json({ error: 'Mentor not found.' });
      }
      slots = Array.isArray(mentor.availabilitySlots)
        ? mentor.availabilitySlots
        : DEFAULT_SLOTS;
      bookedTimes = mockSessions
        .filter((s) => s.mentorId === mentorId && s.date === date && s.status !== 'Cancelled')
        .map((s) => s.time);
    }

    const availableSlots = slots.filter((slot) => !bookedTimes.includes(slot));
    return res.json({
      mentorId,
      date,
      allSlots: slots,
      bookedTimes,
      availableSlots,
    });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to check availability.',
    });
  }
});

// GET /api/sessions?status=...
router.get(
  '/sessions',
  authenticateCentralAuth,
  requireRole('student', 'mentor'),
  async (req: Request, res: Response) => {
  try {
    const status = String(req.query.status || '').trim();

    if (isDbConnected()) {
      const upcomingDocs = await SessionModel.find(
        { status: 'Upcoming' },
        { sessionId: 1, date: 1, time: 1 },
      ).lean();
      const pastIds = upcomingDocs
        .filter((s) => isSessionPast(s.date, s.time))
        .map((s) => s.sessionId);
      if (pastIds.length > 0) {
        await SessionModel.updateMany(
          { sessionId: { $in: pastIds } },
          {
            $set: {
              status: 'Cancelled',
              cancellationReason: 'Expired (session time passed)',
            },
          },
        );
      }

      const query =
        status && status !== 'All' ? { status: status as SessionStatus } : {};
      const [docs, mentorDocs] = await Promise.all([
        SessionModel.find(query).sort({ createdAt: -1 }).lean(),
        MentorModel.find({}, { mentorId: 1, name: 1, role: 1 }).lean(),
      ]);
      const mentorMap = new Map(mentorDocs.map((m) => [m.mentorId, m]));
      const mapped = docs.map((s) => {
        const mentor = mentorMap.get(s.mentorId);
        return {
          id: s.sessionId,
          mentorId: s.mentorId,
          mentorName: mentor?.name,
          mentorRole: mentor?.role,
          studentName: s.studentName,
          studentEmail: s.studentEmail,
          meetingLink: s.meetingLink,
          exactStartTime: s.exactStartTime,
          cancellationReason: s.cancellationReason,
          topic: s.topic,
          date: s.date,
          time: s.time,
          duration: s.duration,
          status: s.status,
          fee: s.fee,
          discountApplied: s.discountApplied,
        };
      });
      return res.json({ sessions: mapped });
    }

    for (const s of mockSessions) {
      if (s.status === 'Upcoming' && isSessionPast(s.date, s.time)) {
        s.status = 'Cancelled';
        (s as typeof s & { cancellationReason?: string }).cancellationReason =
          'Expired (session time passed)';
      }
    }

    const filtered =
      !status || status === 'All'
        ? mockSessions
        : mockSessions.filter((s) => s.status === status);

    const enriched = filtered.map((s) => {
      const mentor = mockMentors.find((m) => m.id === s.mentorId);
      return {
        ...s,
        mentorName: mentor?.name,
        mentorRole: mentor?.role,
      };
    });

    return res.json({ sessions: enriched });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load sessions.',
    });
  }
});

// GET or POST /api/book-mentor
router.all(
  '/book-mentor',
  authenticateCentralAuth,
  requireRole('student', 'mentor'),
  async (req: Request, res: Response) => {
  try {
    const mentorId = (req.body?.mentorId ?? req.query.mentorId) as string | undefined;
    const date = (req.body?.date ?? req.query.date) as string | undefined;
    const time = (req.body?.time ?? req.query.time) as string | undefined;
    const topic = (req.body?.topic ?? req.query.topic) as string | undefined;
    const serviceId = (req.body?.serviceId ?? req.query.serviceId) as string | undefined;
    const studentName = (req.body?.studentName ?? req.query.studentName) as string | undefined;
    const studentEmail = (req.body?.studentEmail ?? req.query.studentEmail) as string | undefined;
    const rawApplyDiscount = req.body?.applyDiscount ?? req.query.applyDiscount;
    const applyDiscount = rawApplyDiscount === true || rawApplyDiscount === 'true';

    if (!mentorId || !date || !time || !topic?.trim()) {
      return res.status(400).json({
        error: 'mentorId, date, time, and topic are required.',
      });
    }

    if (isDbConnected()) {
      const mentor = await MentorModel.findOne({ mentorId }).lean();
      if (!mentor) {
        return res.status(404).json({ error: 'Mentor not found.' });
      }

      const conflict = await SessionModel.findOne({
        mentorId,
        date,
        time,
        status: { $ne: 'Cancelled' },
      }).lean();

      if (conflict) {
        return res.status(409).json({
          error: `Time slot ${time} on ${date} is already booked for ${mentor.name}.`,
        });
      }

      const rewardUserId = String(
        req.auth!.sub ||
          req.body?.userId ||
          req.query.userId ||
          studentEmail ||
          'default-user',
      )
        .trim()
        .toLowerCase();

      let discountPct = 0;
      const userReward =
        (await UserRewardModel.findOne({ userId: rewardUserId })) ??
        (await UserRewardModel.findOne({ userId: 'default-user' }));
      const activeReward = userReward?.availableRewards?.[0];
      const remainingUses = activeReward
        ? (activeReward.remainingUses ?? activeReward.maxUses ?? 3)
        : 0;

      if (applyDiscount && activeReward && remainingUses > 0) {
        discountPct = activeReward.discountPct || calculateDiscountPctForRank(userReward.rank);
      }

      const mentorServices = resolveServices(mentor);
      const selectedService = serviceId
        ? mentorServices.find((s) => s.id === serviceId) ?? mentorServices[0]
        : mentorServices[0];
      const baseFee = selectedService ? selectedService.priceLkr : mentor.fee;
      const baseDuration = selectedService ? selectedService.durationMin : mentor.durationMin;

      const discountApplied = Math.round((baseFee * discountPct) / 100);
      const sessionId = `session-${Date.now()}`;

      const created = await SessionModel.create({
        sessionId,
        mentorId: mentor.mentorId,
        studentSubject: req.auth!.sub,
        studentName: studentName?.trim() || req.auth!.fullName || 'DevCraft Student',
        studentEmail: studentEmail?.trim() || req.auth!.email || 'student@devcraft.io',
        topic: selectedService && serviceId
          ? `${selectedService.name}: ${topic.trim()}`
          : topic.trim(),
        date,
        time,
        duration: baseDuration,
        status: 'Upcoming',
        fee: baseFee - discountApplied,
        discountApplied,
        paymentStatus: 'Demo',
      });

      if (applyDiscount && activeReward && userReward && remainingUses > 0) {
        const nextRemaining = remainingUses - 1;
        userReward.usedRewards.unshift({
          id: `used-${Date.now()}`,
          title: activeReward.title,
          usedOn: new Date().toISOString().slice(0, 10),
          mentor: mentor.name,
          topic: topic.trim(),
          saved: discountApplied,
        });
        if (nextRemaining <= 0) {
          userReward.availableRewards.shift();
        } else {
          activeReward.maxUses = activeReward.maxUses ?? 3;
          activeReward.remainingUses = nextRemaining;
        }
        await userReward.save();
      }

      return res.status(201).json({
        message: 'Session booked successfully.',
        session: {
          id: created.sessionId,
          mentorId: created.mentorId,
          topic: created.topic,
          date: created.date,
          time: created.time,
          duration: created.duration,
          status: created.status,
          fee: created.fee,
          discountApplied: created.discountApplied,
        },
      });
    }

    // Fallback in-memory path
    const mentor = mockMentors.find((m) => m.id === mentorId);
    if (!mentor) {
      return res.status(404).json({ error: 'Mentor not found.' });
    }

    const conflict = mockSessions.find(
      (s) => s.mentorId === mentorId && s.date === date && s.time === time && s.status !== 'Cancelled',
    );
    if (conflict) {
      return res.status(409).json({
        error: `Time slot ${time} on ${date} is already booked for ${mentor.name}.`,
      });
    }

    const activeReward = mockRewards.availableRewards[0];
    const discountPct =
      applyDiscount && activeReward
        ? activeReward.discountPct || calculateDiscountPctForRank(mockRewards.rank)
        : 0;
    const discountApplied = Math.round((mentor.fee * discountPct) / 100);

    const newSession: Session = {
      id: `session-${Date.now()}`,
      mentorId: mentor.id,
      topic: topic.trim(),
      date,
      time,
      duration: mentor.durationMin,
      status: 'Upcoming',
      fee: mentor.fee - discountApplied,
      discountApplied,
    };

    mockSessions.unshift(newSession);

    if (applyDiscount && activeReward) {
      mockRewards.availableRewards.shift();
      mockRewards.usedRewards.unshift({
        id: `used-${Date.now()}`,
        title: activeReward.title,
        usedOn: new Date().toISOString().slice(0, 10),
        mentor: mentor.name,
        topic: topic.trim(),
        saved: discountApplied,
      });
    }

    return res.status(201).json({
      message: 'Session booked successfully (in-memory mode).',
      session: newSession,
    });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to book session.',
    });
  }
});

// GET or PATCH /api/sessions/:sessionId/cancel
router.all(
  '/sessions/:sessionId/cancel',
  authenticateCentralAuth,
  requireRole('student', 'mentor'),
  async (req: Request, res: Response) => {
  try {
    const { sessionId } = req.params;
    const sub = req.auth!.sub;
    const cancelledBy = String(
      req.body?.cancelledBy ?? req.query.cancelledBy ?? '',
    )
      .trim()
      .toLowerCase();
    const rawReason = String(
      req.body?.cancellationReason ?? req.query.cancellationReason ?? '',
    ).trim();
    const cancellationReason =
      rawReason ||
      (cancelledBy === 'mentor'
        ? 'Cancelled by mentor'
        : cancelledBy === 'student'
          ? 'Cancelled by student'
          : cancelledBy === 'expired'
            ? 'Expired (session time passed)'
            : 'Cancelled');

    if (isDbConnected()) {
      const session = await SessionModel.findOne({ sessionId });
      if (!session) {
        return res.status(404).json({ error: 'Session not found.' });
      }
      const mentor = await MentorModel.findOne({ mentorId: session.mentorId }).lean();
      const isMentorOwner = Boolean(mentor?.authSubject && mentor.authSubject === sub);
      const isStudentOwner = Boolean(
        !session.studentSubject || session.studentSubject === sub,
      );
      if (!isMentorOwner && !isStudentOwner) {
        return res.status(403).json({
          error: 'Forbidden: You do not own this session.',
        });
      }
      session.status = 'Cancelled';
      session.cancellationReason = cancellationReason;
      await session.save();
      return res.json({
        message: 'Session cancelled.',
        session: {
          id: session.sessionId,
          mentorId: session.mentorId,
          topic: session.topic,
          date: session.date,
          time: session.time,
          duration: session.duration,
          status: session.status,
          fee: session.fee,
          discountApplied: session.discountApplied,
          cancellationReason: session.cancellationReason,
        },
      });
    }

    const session = mockSessions.find((s) => s.id === sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    session.status = 'Cancelled';
    (session as typeof session & { cancellationReason?: string }).cancellationReason =
      cancellationReason;
    return res.json({ message: 'Session cancelled.', session });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to cancel session.',
    });
  }
});

// GET or PATCH /api/sessions/:sessionId/complete
router.all(
  '/sessions/:sessionId/complete',
  authenticateCentralAuth,
  requireRole('mentor'),
  async (req: Request, res: Response) => {
  try {
    const { sessionId } = req.params;
    const sub = req.auth!.sub;

    if (isDbConnected()) {
      const session = await SessionModel.findOne({ sessionId });
      if (!session) {
        return res.status(404).json({ error: 'Session not found.' });
      }
      const mentor = await MentorModel.findOne({ mentorId: session.mentorId }).lean();
      if (!mentor || (mentor.authSubject && mentor.authSubject !== sub)) {
        return res.status(403).json({
          error: 'Forbidden: Only the assigned mentor can complete this session.',
        });
      }
      session.status = 'Completed';
      await session.save();
      return res.json({
        message: 'Session marked as completed.',
        session: {
          id: session.sessionId,
          mentorId: session.mentorId,
          topic: session.topic,
          date: session.date,
          time: session.time,
          duration: session.duration,
          status: session.status,
          fee: session.fee,
          discountApplied: session.discountApplied,
          meetingLink: session.meetingLink,
        },
      });
    }

    const session = mockSessions.find((s) => s.id === sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    session.status = 'Completed';
    return res.json({ message: 'Session marked as completed.', session });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to complete session.',
    });
  }
});

// GET or PATCH /api/sessions/:sessionId/meeting-link
router.all(
  '/sessions/:sessionId/meeting-link',
  authenticateCentralAuth,
  requireRole('mentor'),
  async (req: Request, res: Response) => {
  try {
    const { sessionId } = req.params;
    const sub = req.auth!.sub;
    const meetingLink = String(req.body?.meetingLink ?? req.query.meetingLink ?? '').trim();
    const exactStartTime = String(
      req.body?.exactStartTime ?? req.query.exactStartTime ?? '',
    ).trim();

    if (!meetingLink) {
      return res.status(400).json({ error: 'meetingLink is required.' });
    }

    if (isDbConnected()) {
      const session = await SessionModel.findOne({ sessionId });
      if (!session) {
        return res.status(404).json({ error: 'Session not found.' });
      }
      const mentor = await MentorModel.findOne({ mentorId: session.mentorId }).lean();
      if (!mentor || (mentor.authSubject && mentor.authSubject !== sub)) {
        return res.status(403).json({
          error: 'Forbidden: Only the assigned mentor can update this meeting link.',
        });
      }
      session.meetingLink = meetingLink;
      if (exactStartTime) {
        session.exactStartTime = exactStartTime;
      }
      await session.save();
      return res.json({
        message: 'Meeting link updated.',
        session: {
          id: session.sessionId,
          mentorId: session.mentorId,
          topic: session.topic,
          date: session.date,
          time: session.time,
          duration: session.duration,
          status: session.status,
          fee: session.fee,
          discountApplied: session.discountApplied,
          meetingLink: session.meetingLink,
          exactStartTime: session.exactStartTime,
        },
      });
    }

    const session = mockSessions.find((s) => s.id === sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    session.meetingLink = meetingLink;
    if (exactStartTime) {
      (session as typeof session & { exactStartTime?: string }).exactStartTime =
        exactStartTime;
    }
    return res.json({ message: 'Meeting link updated.', session });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to update meeting link.',
    });
  }
});

// GET or PATCH /api/mentors/:mentorId/slots
router.all(
  '/mentors/:mentorId/slots',
  authenticateCentralAuth,
  requireRole('mentor'),
  async (req: Request, res: Response) => {
  try {
    const { mentorId } = req.params;
    const sub = req.auth!.sub;
    const rawSlots = req.body?.slots ?? req.query.slots;
    const slots: string[] = Array.isArray(rawSlots)
      ? rawSlots.map((s) => String(s).trim()).filter(Boolean)
      : typeof rawSlots === 'string'
        ? rawSlots.split(',').map((s) => s.trim()).filter(Boolean)
        : [];

    if (slots.length === 0) {
      return res.status(400).json({ error: 'At least one availability slot is required.' });
    }

    if (isDbConnected()) {
      const existing = await MentorModel.findOne({ mentorId }).lean();
      if (!existing) {
        return res.status(404).json({ error: 'Mentor not found.' });
      }
      if (existing.authSubject && existing.authSubject !== sub) {
        return res.status(403).json({
          error: 'Forbidden: You cannot modify another mentor’s availability slots.',
        });
      }
      const mentor = await MentorModel.findOneAndUpdate(
        { mentorId },
        { $set: { availabilitySlots: slots, authSubject: existing.authSubject || sub } },
        { new: true },
      ).lean();

      if (!mentor) {
        return res.status(404).json({ error: 'Mentor not found.' });
      }
      return res.json({
        message: 'Availability slots updated.',
        mentor: {
          id: mentor.mentorId,
          name: mentor.name,
          role: mentor.role,
          skills: mentor.skills,
          fee: mentor.fee,
          durationMin: mentor.durationMin,
          description: mentor.description,
          availabilitySlots: mentor.availabilitySlots,
          services: resolveServices(mentor),
        },
      });
    }

    const mentor = mockMentors.find((m) => m.id === mentorId);
    if (!mentor) {
      return res.status(404).json({ error: 'Mentor not found.' });
    }
    mentor.availabilitySlots = slots;
    return res.json({ message: 'Availability slots updated.', mentor });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to update availability slots.',
    });
  }
});

// GET or PATCH /api/mentors/:mentorId/update — update mentor pricing, duration, role, bio
router.all(
  '/mentors/:mentorId/update',
  authenticateCentralAuth,
  requireRole('mentor'),
  async (req: Request, res: Response) => {
  try {
    const { mentorId } = req.params;
    const sub = req.auth!.sub;
    const rawFee = req.body?.fee ?? req.query.fee;
    const rawDuration = req.body?.durationMin ?? req.query.durationMin;
    const role = (req.body?.role ?? req.query.role) as string | undefined;
    const description = (req.body?.description ?? req.query.description) as string | undefined;
    const rawSkills = req.body?.skills ?? req.query.skills;
    const rawServices = req.body?.services ?? req.query.services;

    const updates: Record<string, unknown> = {};
    if (rawFee !== undefined && String(rawFee).trim() !== '') {
      const fee = Number(rawFee);
      if (Number.isNaN(fee) || fee < 0) {
        return res.status(400).json({ error: 'Fee must be a non-negative number.' });
      }
      updates.fee = fee;
    }
    if (rawDuration !== undefined && String(rawDuration).trim() !== '') {
      const durationMin = Number(rawDuration);
      if (Number.isNaN(durationMin) || durationMin <= 0) {
        return res.status(400).json({ error: 'Duration must be a positive number.' });
      }
      updates.durationMin = durationMin;
    }
    if (role !== undefined && role.trim()) {
      updates.role = role.trim();
    }
    if (description !== undefined && description.trim()) {
      updates.description = description.trim();
    }
    if (rawSkills !== undefined) {
      const skills = Array.isArray(rawSkills)
        ? rawSkills.map((s) => String(s).trim()).filter(Boolean)
        : String(rawSkills)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
      updates.skills = skills;
    }
    if (rawServices !== undefined) {
      try {
        const parsed =
          typeof rawServices === 'string' ? JSON.parse(rawServices) : rawServices;
        if (Array.isArray(parsed)) {
          const sanitized = parsed
            .filter((item) => item && String(item.name || '').trim())
            .map((item, idx) => ({
              id: String(item.id || `svc-${idx + 1}`),
              name: String(item.name).trim(),
              description: String(item.description || '').trim(),
              durationMin: Math.max(15, Number(item.durationMin) || 60),
              priceLkr: Math.max(0, Number(item.priceLkr) || 0),
              isPrimary: Boolean(item.isPrimary || idx === 0),
            }));
          updates.services = sanitized;
          if (sanitized[0]) {
            if (updates.fee === undefined) updates.fee = sanitized[0].priceLkr;
            if (updates.durationMin === undefined) {
              updates.durationMin = sanitized[0].durationMin;
            }
          }
        }
      } catch {
        return res.status(400).json({ error: 'Invalid services JSON payload.' });
      }
    }

    if (isDbConnected()) {
      const existing = await MentorModel.findOne({ mentorId }).lean();
      if (!existing) {
        return res.status(404).json({ error: 'Mentor not found.' });
      }
      if (existing.authSubject && existing.authSubject !== sub) {
        return res.status(403).json({
          error: 'Forbidden: You cannot modify another mentor’s profile.',
        });
      }
      const mentor = await MentorModel.findOneAndUpdate(
        { mentorId },
        { $set: { ...updates, authSubject: existing.authSubject || sub } },
        { new: true },
      ).lean();

      if (!mentor) {
        return res.status(404).json({ error: 'Mentor not found.' });
      }
      return res.json({
        message: 'Mentor profile and pricing updated.',
        mentor: {
          id: mentor.mentorId,
          name: mentor.name,
          role: mentor.role,
          skills: mentor.skills,
          fee: mentor.fee,
          durationMin: mentor.durationMin,
          description: mentor.description,
          availabilitySlots: mentor.availabilitySlots,
          services: resolveServices(mentor),
        },
      });
    }

    const mentor = mockMentors.find((m) => m.id === mentorId);
    if (!mentor) {
      return res.status(404).json({ error: 'Mentor not found.' });
    }
    Object.assign(mentor, updates);
    return res.json({ message: 'Mentor profile and pricing updated.', mentor });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to update mentor profile.',
    });
  }
});

export default router;
