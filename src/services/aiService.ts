import { GoogleGenerativeAI } from '@google/generative-ai';

export type AIMentorMode = 'explain' | 'debug' | 'review';

export type AIChatTurn = {
  role: 'user' | 'ai';
  text: string;
};

const SYSTEM_PROMPT = `You are DevCraft AI Mentor for MERN stack (MongoDB, Express, React, Node.js) developers.
Rules:
- Address the user directly ("you"), never refer to them in the third person ("the student").
- Give a direct, helpful, concise answer to what the user asked.
- If the user enters a broad topic or single word (e.g. "react"), briefly explain what it is and show a minimal practical example.
- Maximum 4-6 short lines or 3-4 brief bullet points, plus 1 minimal code snippet if helpful.
- Do NOT include greetings, filler analogies, unrelated background, or closing remarks.`;

const MODE_INSTRUCTIONS: Record<AIMentorMode, string> = {
  explain: 'Give a crisp, direct explanation in 3-5 sentences (plus a tiny code example if helpful).',
  debug: 'If an error or buggy code is given, state the exact cause in 1-2 sentences and show the fix; if it is a general question, answer it directly.',
  review: 'List only the top 2-3 specific issues or improvements in the code, briefly.',
};

export async function generateMentorReply(options: {
  prompt: string;
  mode?: AIMentorMode;
  codeSnippet?: string;
  history?: AIChatTurn[];
}): Promise<{
  reply: string;
  provider: 'gemini' | 'fallback';
  tokensUsed?: number;
}> {
  const { prompt, mode = 'explain', codeSnippet, history = [] } = options;
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  const fullPrompt = [
    `[Mode: ${mode.toUpperCase()}] ${MODE_INSTRUCTIONS[mode]}`,
    codeSnippet?.trim() ? `\nCode / Error Context:\n\`\`\`\n${codeSnippet.trim()}\n\`\`\`` : '',
    `\nQuestion:\n${prompt}`,
  ]
    .filter(Boolean)
    .join('\n');

  if (!apiKey) {
    return {
      provider: 'fallback',
      reply: `[Demo Mode — Add GEMINI_API_KEY in devcraft-backend/.env for live Gemini AI]\n\nQuick ${mode} breakdown for "${prompt}":\n\n1. Check your component props/state or Express route handler parameters.\n2. Verify your API request URL and JSON payload in the Network tab.\n3. If you're still stuck, click "Book Human Mentor" for a 1:1 session.`,
    };
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const candidateModels = [
    process.env.GEMINI_MODEL || 'gemini-3.8-flash',
    'gemini-flash-lite-latest',
  ].filter((v, i, arr) => arr.indexOf(v) === i);

  const rawHistory = history.slice(-10);
  const geminiHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
  for (const turn of rawHistory) {
    const mappedRole = turn.role === 'user' ? 'user' : 'model';
    if (geminiHistory.length === 0 && mappedRole !== 'user') continue;
    if (
      geminiHistory.length > 0 &&
      geminiHistory[geminiHistory.length - 1].role === mappedRole
    ) {
      continue;
    }
    geminiHistory.push({ role: mappedRole, parts: [{ text: turn.text }] });
  }
  if (
    geminiHistory.length > 0 &&
    geminiHistory[geminiHistory.length - 1].role === 'user'
  ) {
    geminiHistory.pop();
  }

  let lastError: unknown;
  for (const modelName of candidateModels) {
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        systemInstruction: SYSTEM_PROMPT,
        generationConfig: {
          maxOutputTokens: 350,
          temperature: 0.4,
        },
      });
      const chat = model.startChat({ history: geminiHistory });
      const result = await Promise.race([
        chat.sendMessage(fullPrompt),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('503 Gemini request timed out')), 10000),
        ),
      ]);
      const text = result.response.text();
      const tokensUsed = result.response.usageMetadata?.totalTokenCount;

      return {
        provider: 'gemini',
        reply: text || 'No response generated. Please try rephrasing your question.',
        tokensUsed,
      };
    } catch (err) {
      lastError = err;
    }
  }

  // If all Gemini models are temporarily experiencing 503/429 high demand, return a clean fallback instead of crashing
  const errMsg = lastError instanceof Error ? lastError.message : '';
  if (errMsg.includes('503') || errMsg.includes('429') || errMsg.includes('high demand')) {
    return {
      provider: 'fallback',
      reply: `Gemini AI is experiencing temporary high traffic right now, so here is a quick ${mode} guide for "${prompt}":\n\n1. Inspect the exact error message or network request in your browser DevTools (Network & Console tabs).\n2. Check your state, props, CORS origin, and route parameters.\n3. Try sending your question again in a few seconds, or click "Book Human Mentor" for live 1:1 help.`,
    };
  }

  throw lastError instanceof Error ? lastError : new Error('Gemini AI request failed.');
}
