import { isDbConnected } from './db.js';

export async function seedDatabase(): Promise<void> {
  if (!isDbConnected()) return;
  // Dummy mentor/session seeding disabled so only real database records appear.
}
