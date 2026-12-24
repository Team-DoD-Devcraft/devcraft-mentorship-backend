import { Router, Request, Response } from 'express';
import { isDbConnected } from '../config/db.js';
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
const DEFAULT_SLOTS = ['09:00', '11:00', '14:00', '16:00', '19:00'];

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

// GET or POST /api/mentors/profile — find or create the logged-in mentor's own profile
router.all('/mentors/profile', async (req: Request, res: Response) => {
  try {
    const email = String(req.body?.email ?? req.query.email ?? '').trim().toLowerCase();
    const name = String(req.body?.name ?? req.query.name ?? '').trim();
    const role = String(req.body?.role ?? req.query.role ?? '').trim() || 'Software Mentor';
    const rawSkills = req.body?.skills ?? req.query.skills;
    const skills: string[] = Array.isArray(rawSkills)
      ? rawSkills.map((s) => String(s).trim()).filter(Boolean)
      : typeof rawSkills === 'string' && rawSkills.trim()
        ? rawSkills.split(',').map((s) => s.trim()).filter(Boolean)
        : ['JavaScript', 'React', 'Node.js'];

    if (!email && !name) {
      return res.status(400).json({ error: 'Mentor email or name is required.' });
    }

    if (isDbConnected()) {
      let m = email
        ? await MentorModel.findOne({ email }).lean()
        : null;
      if (!m && name) {
        const firstWord = name.split(/\s+/)[0];
        m = await MentorModel.findOne({
          name: { $regex: new RegExp(`^${firstWord}$`, 'i') },
        }).lean();
      }
      if (!m) {
        const mentorId = `mentor-${Date.now()}`;
        const created = await MentorModel.create({
          mentorId,
          name: name || email.split('@')[0],
          email: email || undefined,
          role,
          skills,
          fee: 2500,
          durationMin: 45,
          description: `1:1 mentorship sessions with ${name || email.split('@')[0]}.`,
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
        name: name || email.split('@')[0],
        email: email || undefined,
        role,
        skills,
        fee: 2500,
        durationMin: 45,
        description: `1:1 mentorship sessions with ${name || email.split('@')[0]}.`,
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
});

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
router.get('/sessions', async (req: Request, res: Response) => {
  try {
    const status = String(req.query.status || '').trim();

    if (isDbConnected()) {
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
router.all('/book-mentor', async (req: Request, res: Response) => {
  try {
    const mentorId = (req.body?.mentorId ?? req.query.mentorId) as string | undefined;
    const date = (req.body?.date ?? req.query.date) as string | undefined;
    const time = (req.body?.time ?? req.query.time) as string | undefined;
    const topic = (req.body?.topic ?? req.query.topic) as string | undefined;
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

      let discountPct = 0;
      const userReward = await UserRewardModel.findOne({ userId: 'default-user' });
      const activeReward = userReward?.availableRewards?.[0];

      if (applyDiscount && activeReward) {
        discountPct = activeReward.discountPct || calculateDiscountPctForRank(userReward.rank);
      }

      const discountApplied = Math.round((mentor.fee * discountPct) / 100);
      const sessionId = `session-${Date.now()}`;

      const created = await SessionModel.create({
        sessionId,
        mentorId: mentor.mentorId,
        topic: topic.trim(),
        date,
        time,
        duration: mentor.durationMin,
        status: 'Upcoming',
        fee: mentor.fee - discountApplied,
        discountApplied,
        paymentStatus: 'Demo',
      });

      if (applyDiscount && activeReward && userReward) {
        userReward.availableRewards.shift();
        userReward.usedRewards.unshift({
          id: `used-${Date.now()}`,
          title: activeReward.title,
          usedOn: new Date().toISOString().slice(0, 10),
          mentor: mentor.name,
          topic: topic.trim(),
          saved: discountApplied,
        });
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
router.all('/sessions/:sessionId/cancel', async (req: Request, res: Response) => {
  try {
    const { sessionId } = req.params;

    if (isDbConnected()) {
      const session = await SessionModel.findOne({ sessionId });
      if (!session) {
        return res.status(404).json({ error: 'Session not found.' });
      }
      session.status = 'Cancelled';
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
        },
      });
    }

    const session = mockSessions.find((s) => s.id === sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    session.status = 'Cancelled';
    return res.json({ message: 'Session cancelled.', session });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to cancel session.',
    });
  }
});

// GET or PATCH /api/sessions/:sessionId/complete
router.all('/sessions/:sessionId/complete', async (req: Request, res: Response) => {
  try {
    const { sessionId } = req.params;

    if (isDbConnected()) {
      const session = await SessionModel.findOne({ sessionId });
      if (!session) {
        return res.status(404).json({ error: 'Session not found.' });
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
router.all('/sessions/:sessionId/meeting-link', async (req: Request, res: Response) => {
  try {
    const { sessionId } = req.params;
    const meetingLink = String(req.body?.meetingLink ?? req.query.meetingLink ?? '').trim();

    if (!meetingLink) {
      return res.status(400).json({ error: 'meetingLink is required.' });
    }

    if (isDbConnected()) {
      const session = await SessionModel.findOne({ sessionId });
      if (!session) {
        return res.status(404).json({ error: 'Session not found.' });
      }
      session.meetingLink = meetingLink;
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
        },
      });
    }

    const session = mockSessions.find((s) => s.id === sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    session.meetingLink = meetingLink;
    return res.json({ message: 'Meeting link updated.', session });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to update meeting link.',
    });
  }
});

// GET or PATCH /api/mentors/:mentorId/slots
router.all('/mentors/:mentorId/slots', async (req: Request, res: Response) => {
  try {
    const { mentorId } = req.params;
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
      const mentor = await MentorModel.findOneAndUpdate(
        { mentorId },
        { $set: { availabilitySlots: slots } },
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
router.all('/mentors/:mentorId/update', async (req: Request, res: Response) => {
  try {
    const { mentorId } = req.params;
    const rawFee = req.body?.fee ?? req.query.fee;
    const rawDuration = req.body?.durationMin ?? req.query.durationMin;
    const role = (req.body?.role ?? req.query.role) as string | undefined;
    const description = (req.body?.description ?? req.query.description) as string | undefined;
    const rawSkills = req.body?.skills ?? req.query.skills;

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

    if (isDbConnected()) {
      const mentor = await MentorModel.findOneAndUpdate(
        { mentorId },
        { $set: updates },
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
