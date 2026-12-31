import { Router, Request, Response } from 'express';
import { isDbConnected } from '../config/db.js';
import { authenticateCentralAuth, requireRole } from '../middleware/auth.js';
import { WalletModel, CoinActivityModel } from '../models/Wallet.js';
import {
  UserRewardModel,
  calculateDiscountPctForRank,
} from '../models/Reward.js';
import {
  AiChatSessionModel,
  type IAiChatMessage,
} from '../models/AiChatSession.js';
import {
  generateMentorReply,
  type AIChatTurn,
  type AIMentorMode,
} from '../services/aiService.js';
import {
  coinActivity as mockActivity,
  coinPackages,
  rewardSummary as mockRewards,
  walletSummary as mockWallet,
} from '../data/mockData.js';

const router = Router();
router.use(authenticateCentralAuth, requireRole('student', 'mentor'));
const QUERY_COIN_COST = 5;

type MockChatSession = {
  chatId: string;
  title: string;
  mode: AIMentorMode;
  messages: IAiChatMessage[];
  updatedAt: string;
};

const mockChatSessions: MockChatSession[] = [];

async function persistChatTurn(params: {
  chatId?: string;
  mode: AIMentorMode;
  userText: string;
  aiReply: string;
  provider: 'gemini' | 'fallback';
  tokensUsed?: number;
}) {
  const nowIso = new Date().toISOString();
  const chatId = params.chatId?.trim() || `chat-${Date.now()}`;
  const title =
    params.userText.length > 48
      ? `${params.userText.slice(0, 48)}...`
      : params.userText;

  const userMsg: IAiChatMessage = {
    id: `user-${Date.now()}`,
    role: 'user',
    text: params.userText,
    createdAt: nowIso,
  };
  const aiMsg: IAiChatMessage = {
    id: `ai-${Date.now() + 1}`,
    role: 'ai',
    text: params.aiReply,
    provider: params.provider,
    tokensUsed: params.tokensUsed,
    createdAt: nowIso,
  };

  if (isDbConnected()) {
    const existing = await AiChatSessionModel.findOne({ chatId });
    if (existing) {
      existing.messages.push(userMsg, aiMsg);
      existing.mode = params.mode;
      await existing.save();
      return { chatId: existing.chatId, title: existing.title };
    }
    const created = await AiChatSessionModel.create({
      chatId,
      userId: 'default-user',
      title,
      mode: params.mode,
      messages: [userMsg, aiMsg],
    });
    return { chatId: created.chatId, title: created.title };
  }

  const existingMock = mockChatSessions.find((c) => c.chatId === chatId);
  if (existingMock) {
    existingMock.messages.push(userMsg, aiMsg);
    existingMock.mode = params.mode;
    existingMock.updatedAt = nowIso;
    return { chatId: existingMock.chatId, title: existingMock.title };
  }
  mockChatSessions.unshift({
    chatId,
    title,
    mode: params.mode,
    messages: [userMsg, aiMsg],
    updatedAt: nowIso,
  });
  return { chatId, title };
}
const DAILY_FREE_COINS = 15;

async function getOrResetWalletDoc() {
  const today = new Date().toISOString().slice(0, 10);
  let wallet = await WalletModel.findOne({ userId: 'default-user' });
  if (!wallet) {
    wallet = await WalletModel.create({
      userId: 'default-user',
      dailyFree: DAILY_FREE_COINS,
      purchased: 50,
      usedToday: 0,
      usedThisWeek: 0,
      lastResetDate: today,
    });
  } else if (wallet.lastResetDate !== today) {
    wallet.dailyFree = DAILY_FREE_COINS;
    wallet.usedToday = 0;
    wallet.lastResetDate = today;
    await wallet.save();

    await CoinActivityModel.create({
      activityId: `act-${Date.now()}`,
      userId: 'default-user',
      date: today,
      type: 'allocation',
      label: 'Daily free coins',
      coins: DAILY_FREE_COINS,
      description: 'Automatic daily coin allocation',
    });
  }
  return wallet;
}

function formatWalletResponse(wallet: {
  dailyFree: number;
  purchased: number;
  usedToday: number;
  usedThisWeek: number;
}) {
  return {
    available: wallet.dailyFree + wallet.purchased,
    dailyFree: wallet.dailyFree,
    purchased: wallet.purchased,
    usedToday: wallet.usedToday,
    usedThisWeek: wallet.usedThisWeek,
  };
}

// GET /api/wallet/balance (lightweight balance-only endpoint for AI Mentor)
router.get('/wallet/balance', async (_req: Request, res: Response) => {
  try {
    if (isDbConnected()) {
      const wallet = await getOrResetWalletDoc();
      return res.json({ wallet: formatWalletResponse(wallet) });
    }
    return res.json({ wallet: mockWallet });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load wallet balance.',
    });
  }
});

// GET /api/wallet
router.get('/wallet', async (_req: Request, res: Response) => {
  try {
    if (isDbConnected()) {
      const wallet = await getOrResetWalletDoc();
      const activities = await CoinActivityModel.find({ userId: 'default-user' })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean();

      return res.json({
        wallet: formatWalletResponse(wallet),
        packages: coinPackages,
        activity: activities.map((a) => ({
          id: a.activityId,
          date: a.date,
          type: a.type,
          label: a.label,
          coins: a.coins,
          description: a.description,
        })),
      });
    }

    return res.json({
      wallet: mockWallet,
      packages: coinPackages,
      activity: mockActivity,
    });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load wallet.',
    });
  }
});

// GET or POST /api/wallet/topup
router.all('/wallet/topup', async (req: Request, res: Response) => {
  try {
    const packageId = (req.body?.packageId ?? req.query.packageId) as string | undefined;
    const selected = coinPackages.find((pack) => pack.id === packageId);

    if (!selected) {
      return res.status(404).json({ error: 'Coin package not found.' });
    }

    const today = new Date().toISOString().slice(0, 10);

    if (isDbConnected()) {
      const wallet = await getOrResetWalletDoc();
      wallet.purchased += selected.coins;
      await wallet.save();

      await CoinActivityModel.create({
        activityId: `act-${Date.now()}`,
        userId: 'default-user',
        date: today,
        type: 'purchase',
        label: 'Coin package top-up',
        coins: selected.coins,
        description: `Purchased ${selected.coins} coins via PayHere`,
      });

      const activities = await CoinActivityModel.find({ userId: 'default-user' })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean();

      return res.status(201).json({
        message: `Added ${selected.coins} coins to your wallet.`,
        wallet: formatWalletResponse(wallet),
        activity: activities.map((a) => ({
          id: a.activityId,
          date: a.date,
          type: a.type,
          label: a.label,
          coins: a.coins,
          description: a.description,
        })),
      });
    }

    mockWallet.purchased += selected.coins;
    mockWallet.available = mockWallet.dailyFree + mockWallet.purchased;
    mockActivity.unshift({
      id: `act-${Date.now()}`,
      date: today,
      type: 'purchase',
      label: 'Coin package top-up',
      coins: selected.coins,
      description: `Purchased ${selected.coins} coins via PayHere (demo)`,
    });

    return res.status(201).json({
      message: `Added ${selected.coins} coins to your wallet.`,
      wallet: mockWallet,
      activity: mockActivity,
    });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Top-up failed.',
    });
  }
});

// GET or POST /api/ai-query
router.all('/ai-query', async (req: Request, res: Response) => {
  try {
    const rawHistory = req.body?.history ?? req.query.history;
    let parsedHistory: AIChatTurn[] | undefined;
    if (Array.isArray(rawHistory)) {
      parsedHistory = rawHistory as AIChatTurn[];
    } else if (typeof rawHistory === 'string' && rawHistory.trim()) {
      try {
        parsedHistory = JSON.parse(rawHistory) as AIChatTurn[];
      } catch {
        parsedHistory = undefined;
      }
    }
    const message = (req.body?.message ?? req.query.message) as string | undefined;
    const mode = ((req.body?.mode ?? req.query.mode) as AIMentorMode | undefined) || 'explain';
    const chatId = (req.body?.chatId ?? req.query.chatId) as string | undefined;
    const codeSnippet = (req.body?.codeSnippet ?? req.query.codeSnippet) as string | undefined;
    const history = parsedHistory;
    const prompt = message?.trim();

    if (!prompt) {
      return res.status(400).json({ error: 'Message is required.' });
    }

    const today = new Date().toISOString().slice(0, 10);

    if (isDbConnected()) {
      const wallet = await getOrResetWalletDoc();
      const available = wallet.dailyFree + wallet.purchased;

      if (available < QUERY_COIN_COST) {
        return res.status(402).json({
          error: 'Insufficient coins. Top up your Coin Wallet or book a human mentor.',
          wallet: formatWalletResponse(wallet),
        });
      }

      const aiResult = await generateMentorReply({
        prompt,
        mode,
        codeSnippet,
        history,
      });

      if (wallet.dailyFree >= QUERY_COIN_COST) {
        wallet.dailyFree -= QUERY_COIN_COST;
      } else {
        const remainder = QUERY_COIN_COST - wallet.dailyFree;
        wallet.dailyFree = 0;
        wallet.purchased -= remainder;
      }
      wallet.usedToday += QUERY_COIN_COST;
      wallet.usedThisWeek += QUERY_COIN_COST;
      await wallet.save();

      await CoinActivityModel.create({
        activityId: `act-${Date.now()}`,
        userId: 'default-user',
        date: today,
        type: 'ai',
        label: 'AI Mentor query',
        coins: -QUERY_COIN_COST,
        description: prompt.slice(0, 60),
      });

      const savedChat = await persistChatTurn({
        chatId,
        mode,
        userText: prompt,
        aiReply: aiResult.reply,
        provider: aiResult.provider,
        tokensUsed: aiResult.tokensUsed,
      });

      return res.json({
        chatId: savedChat.chatId,
        chatTitle: savedChat.title,
        reply: aiResult.reply,
        provider: aiResult.provider,
        tokensUsed: aiResult.tokensUsed,
        coinsDeducted: QUERY_COIN_COST,
        wallet: formatWalletResponse(wallet),
      });
    }

    if (mockWallet.available < QUERY_COIN_COST) {
      return res.status(402).json({
        error: 'Insufficient coins. Top up your Coin Wallet or book a human mentor.',
        wallet: mockWallet,
      });
    }

    const aiResult = await generateMentorReply({
      prompt,
      mode,
      codeSnippet,
      history,
    });

    if (mockWallet.dailyFree >= QUERY_COIN_COST) {
      mockWallet.dailyFree -= QUERY_COIN_COST;
    } else {
      const remainder = QUERY_COIN_COST - mockWallet.dailyFree;
      mockWallet.dailyFree = 0;
      mockWallet.purchased -= remainder;
    }
    mockWallet.available = mockWallet.dailyFree + mockWallet.purchased;
    mockWallet.usedToday += QUERY_COIN_COST;
    mockWallet.usedThisWeek += QUERY_COIN_COST;

    mockActivity.unshift({
      id: `act-${Date.now()}`,
      date: today,
      type: 'ai',
      label: 'AI Mentor query',
      coins: -QUERY_COIN_COST,
      description: prompt.slice(0, 60),
    });

    const savedChat = await persistChatTurn({
      chatId,
      mode,
      userText: prompt,
      aiReply: aiResult.reply,
      provider: aiResult.provider,
      tokensUsed: aiResult.tokensUsed,
    });

    return res.json({
      chatId: savedChat.chatId,
      chatTitle: savedChat.title,
      reply: aiResult.reply,
      provider: aiResult.provider,
      tokensUsed: aiResult.tokensUsed,
      coinsDeducted: QUERY_COIN_COST,
      wallet: mockWallet,
    });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to process AI query.',
    });
  }
});

// GET /api/ai-chats
router.get('/ai-chats', async (_req: Request, res: Response) => {
  try {
    if (isDbConnected()) {
      const docs = await AiChatSessionModel.find({ userId: 'default-user' })
        .sort({ updatedAt: -1 })
        .limit(40)
        .lean();
      return res.json({
        chats: docs.map((d) => ({
          chatId: d.chatId,
          title: d.title,
          mode: d.mode,
          messageCount: Array.isArray(d.messages) ? d.messages.length : 0,
          updatedAt: d.updatedAt ? new Date(d.updatedAt).toISOString() : new Date().toISOString(),
        })),
      });
    }

    const sorted = [...mockChatSessions].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
    return res.json({
      chats: sorted.map((c) => ({
        chatId: c.chatId,
        title: c.title,
        mode: c.mode,
        messageCount: c.messages.length,
        updatedAt: c.updatedAt,
      })),
    });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load chat history.',
    });
  }
});

// GET /api/ai-chats/:chatId
router.get('/ai-chats/:chatId', async (req: Request, res: Response) => {
  try {
    const { chatId } = req.params;
    if (isDbConnected()) {
      const doc = await AiChatSessionModel.findOne({ chatId }).lean();
      if (!doc) {
        return res.status(404).json({ error: 'Chat session not found.' });
      }
      return res.json({
        chat: {
          chatId: doc.chatId,
          title: doc.title,
          mode: doc.mode,
          messages: doc.messages,
          updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : new Date().toISOString(),
        },
      });
    }

    const found = mockChatSessions.find((c) => c.chatId === chatId);
    if (!found) {
      return res.status(404).json({ error: 'Chat session not found.' });
    }
    return res.json({ chat: found });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load chat session.',
    });
  }
});

// GET /api/ai-chats/:chatId/delete
router.all('/ai-chats/:chatId/delete', async (req: Request, res: Response) => {
  try {
    const { chatId } = req.params;
    if (isDbConnected()) {
      await AiChatSessionModel.deleteOne({ chatId });
      return res.json({ message: 'Chat deleted.' });
    }
    const idx = mockChatSessions.findIndex((c) => c.chatId === chatId);
    if (idx !== -1) mockChatSessions.splice(idx, 1);
    return res.json({ message: 'Chat deleted.' });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to delete chat.',
    });
  }
});

// GET /api/rewards
router.get('/rewards', async (req: Request, res: Response) => {
  try {
    const userId = String(req.auth?.sub || req.query.userId || 'default-user')
      .trim()
      .toLowerCase();
    const rawXp = req.query.xp !== undefined ? Number(req.query.xp) : undefined;
    const rawRank = req.query.rank !== undefined ? Number(req.query.rank) : undefined;
    const hasLiveXp = rawXp !== undefined && Number.isFinite(rawXp) && rawXp >= 0;
    const hasLiveRank =
      rawRank !== undefined && Number.isFinite(rawRank) && rawRank >= 0;

    if (isDbConnected()) {
      let rewardDoc = await UserRewardModel.findOne({ userId });
      if (!rewardDoc) {
        rewardDoc = await UserRewardModel.create({
          userId,
          xp: hasLiveXp ? rawXp! : 0,
          rank: hasLiveRank ? rawRank! : 0,
          availableRewards: [],
          usedRewards: [],
        });
      } else {
        let changed = false;
        if (hasLiveXp && rewardDoc.xp !== rawXp) {
          rewardDoc.xp = rawXp!;
          changed = true;
        }
        if (hasLiveRank && rewardDoc.rank !== rawRank) {
          rewardDoc.rank = rawRank!;
          changed = true;
        }
        if (changed) {
          await rewardDoc.save();
        }
      }

      const tierDiscountPct = calculateDiscountPctForRank(rewardDoc.rank);

      // Grant one 3-session discount reward automatically when eligible and no reward has been granted yet
      if (
        tierDiscountPct > 0 &&
        rewardDoc.availableRewards.length === 0 &&
        rewardDoc.usedRewards.length === 0
      ) {
        rewardDoc.availableRewards.push({
          id: `reward-rank-${Date.now()}`,
          title: `${tierDiscountPct}% Off 1:1 Mentor Session`,
          meta: [
            `Leaderboard Rank #${rewardDoc.rank}`,
            'Valid for 3 booked sessions',
          ],
          description:
            'Earned from your live leaderboard ranking. One discount reward can be used on up to 3 mentor session bookings.',
          originalPrice: 2500,
          discountPct: tierDiscountPct,
          maxUses: 3,
          remainingUses: 3,
        });
        await rewardDoc.save();
      }

      const normalizedAvailable = rewardDoc.availableRewards.map((item) => ({
        id: item.id,
        title: item.title,
        meta: item.meta,
        description: item.description,
        originalPrice: item.originalPrice,
        discountPct: item.discountPct,
        maxUses: item.maxUses ?? 3,
        remainingUses: item.remainingUses ?? item.maxUses ?? 3,
      }));

      return res.json({
        xp: rewardDoc.xp,
        rank: rewardDoc.rank,
        tierDiscountPct,
        availableRewards: normalizedAvailable,
        usedRewards: rewardDoc.usedRewards,
      });
    }

    const fallbackXp = hasLiveXp ? rawXp! : 0;
    const fallbackRank = hasLiveRank ? rawRank! : 0;
    return res.json({
      xp: fallbackXp,
      rank: fallbackRank,
      tierDiscountPct: calculateDiscountPctForRank(fallbackRank),
      availableRewards: [],
      usedRewards: [],
    });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load rewards.',
    });
  }
});

export default router;
