import mongoose, { Schema, Document } from 'mongoose';

export interface IAiChatMessage {
  id: string;
  role: 'user' | 'ai';
  text: string;
  provider?: 'gemini' | 'fallback';
  tokensUsed?: number;
  createdAt: string;
}

export interface IAiChatSession extends Document {
  chatId: string;
  userId: string;
  title: string;
  mode: 'explain' | 'debug' | 'review';
  messages: IAiChatMessage[];
  createdAt: Date;
  updatedAt: Date;
}

const AiChatMessageSchema = new Schema<IAiChatMessage>(
  {
    id: { type: String, required: true },
    role: { type: String, enum: ['user', 'ai'], required: true },
    text: { type: String, required: true },
    provider: { type: String, enum: ['gemini', 'fallback'] },
    tokensUsed: { type: Number },
    createdAt: { type: String, required: true },
  },
  { _id: false },
);

const AiChatSessionSchema = new Schema<IAiChatSession>(
  {
    chatId: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true, default: 'default-user', index: true },
    title: { type: String, required: true },
    mode: {
      type: String,
      enum: ['explain', 'debug', 'review'],
      default: 'explain',
    },
    messages: { type: [AiChatMessageSchema], default: [] },
  },
  { timestamps: true },
);

export const AiChatSessionModel = mongoose.model<IAiChatSession>(
  'AiChatSession',
  AiChatSessionSchema,
);
