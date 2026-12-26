import { connectDB } from './config/db.js';
import { getEnvConfig } from './config/env.js';
import { seedDatabase } from './seeds/seedData.js';
import { startDailyCoinCron } from './services/cronService.js';
import { createApp } from './app.js';

async function startServer() {
  const { port } = getEnvConfig();
  await connectDB();
  await seedDatabase();
  startDailyCoinCron();

  const app = createApp();
  app.listen(port, () => {
    console.log(`Server running on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
