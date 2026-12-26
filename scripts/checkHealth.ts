import dotenv from 'dotenv';

dotenv.config();

const port = process.env.PORT || '5000';
const baseUrl = (process.env.APP_URL || `http://127.0.0.1:${port}`).replace(/\/+$/, '');
const healthUrl = `${baseUrl}/api/health`;

async function main() {
  const res = await fetch(healthUrl);
  const body = await res.text();
  if (!res.ok) {
    console.error(`Health check failed (${res.status}): ${body}`);
    process.exit(1);
  }
  console.log(`Health check OK (${res.status}): ${body}`);
}

main().catch((err) => {
  console.error('Health check error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
