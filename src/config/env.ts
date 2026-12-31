import dotenv from 'dotenv';

dotenv.config();

export function getEnvConfig() {
  const port = Number(process.env.PORT || 5000);
  const mongoUri = (process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/devcraft').trim();
  const clientUrl = (process.env.CLIENT_URL || '').trim();
  const allowedOrigins = [
    clientUrl,
    'https://devcraft-frontend-production.up.railway.app',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:5174',
  ].filter(Boolean);

  return {
    port: Number.isInteger(port) && port > 0 ? port : 5000,
    nodeEnv: (process.env.NODE_ENV || 'development').trim(),
    mongoUri,
    clientUrl,
    allowedOrigins,
    authIssuer: (process.env.AUTH_ISSUER || '').trim(),
    authAudience: (process.env.AUTH_AUDIENCE || '').trim(),
    authJwksUrl: (process.env.AUTH_JWKS_URL || '').trim(),
    aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    payhereConfigured: Boolean(
      process.env.PAYHERE_MERCHANT_ID?.trim() &&
        process.env.PAYHERE_MERCHANT_SECRET?.trim(),
    ),
  };
}
