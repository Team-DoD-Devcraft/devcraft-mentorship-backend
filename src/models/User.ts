import mongoose, { Document, Schema } from 'mongoose';

export type UserRole = 'student' | 'mentor' | 'admin';

export interface IUser extends Document {
  email: string;
  fullName: string;
  contactNumber?: string;
  passwordHash: string;
  role: UserRole;
  title?: string;
  skills: string[];
}

const UserSchema = new Schema<IUser>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    fullName: { type: String, required: true, trim: true },
    contactNumber: { type: String, trim: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ['student', 'mentor', 'admin'],
      default: 'student',
    },
    title: { type: String, trim: true },
    skills: { type: [String], default: [] },
  },
  { timestamps: true },
);

export const UserModel = mongoose.model<IUser>('User', UserSchema);
