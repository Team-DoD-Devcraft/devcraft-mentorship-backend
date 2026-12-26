# DevCraft Mentorship Backend (Module 05)

Express + TypeScript + MongoDB backend for **DevCraft Mentorship**, AI Mentor, Coin Wallet, Leaderboard Rewards, and PayHere checkout.

## Project Structure

```text
devcraft-backend/
├── docs/              # API reference documentation
├── scripts/           # Utility & health-check scripts
├── src/
│   ├── config/        # Database connection & environment config
│   ├── controllers/   # Route controller handlers
│   ├── data/          # Fallback & static package data
│   ├── middleware/    # Request logger & global error handler
│   ├── models/        # Mongoose schemas (Mentor, Session, Wallet, Reward, User, AiChatSession)
│   ├── routes/        # Express route modules
│   ├── seeds/         # Database seeding entrypoint
│   ├── services/      # Gemini AI service & daily coin cron job
│   ├── utils/         # Shared async/helper utilities
│   ├── app.ts         # Express app setup
│   └── index.ts       # Server startup entrypoint
├── tests/             # Automated API tests (node:test + tsx)
├── Dockerfile
└── package.json
```

## Environment Variables

Create a `.env` file in `devcraft-backend/`:

```env
PORT=5000
APP_URL=http://localhost:5000
CLIENT_URL=http://localhost:5173
MONGO_URI=mongodb://127.0.0.1:27017/devcraft_mentorship
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
PAYHERE_MERCHANT_ID=
PAYHERE_MERCHANT_SECRET=
```

## Scripts

- `npm run dev` — Start development server with `tsx watch src/index.ts`
- `npm run build` — Compile TypeScript to `dist/`
- `npm start` — Run compiled server (`node dist/index.js`)
- `npm test` — Run automated API tests (`tests/*.test.ts`)
- `npm run seed` — Run database seed script
- `npm run health:check` — Verify `/api/health` on the running server
