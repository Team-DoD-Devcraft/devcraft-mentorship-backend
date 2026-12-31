import mongoose, { Schema, Document } from 'mongoose';

export interface IMentorService {
  id: string;
  name: string;
  description: string;
  durationMin: number;
  priceLkr: number;
  isPrimary?: boolean;
}

export interface IMentor extends Document {
  mentorId: string;
  authSubject?: string;
  name: string;
  email?: string;
  role: string;
  skills: string[];
  fee: number;
  durationMin: number;
  description: string;
  availabilitySlots: string[];
  services?: IMentorService[];
}

const MentorSchema = new Schema<IMentor>(
  {
    mentorId: { type: String, required: true, unique: true },
    authSubject: { type: String, index: true, sparse: true },
    name: { type: String, required: true },
    email: { type: String, index: true },
    role: { type: String, required: true },
    skills: [{ type: String }],
    fee: { type: Number, required: true },
    durationMin: { type: Number, required: true },
    description: { type: String, required: true },
    availabilitySlots: {
      type: [String],
      default: [],
    },
    services: {
      type: [
        {
          id: { type: String, required: true },
          name: { type: String, required: true },
          description: { type: String, default: '' },
          durationMin: { type: Number, required: true },
          priceLkr: { type: Number, required: true },
          isPrimary: { type: Boolean, default: false },
        },
      ],
      default: undefined,
    },
  },
  { timestamps: true },
);

export const MentorModel = mongoose.model<IMentor>('Mentor', MentorSchema);
