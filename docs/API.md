# DevCraft Mentorship Backend — API Reference

Base URL: `http://localhost:5000/api`

## Health
- `GET /api/health` — Returns service status, database mode (`mongodb` or `in-memory-fallback`), AI status, and PayHere status.

## Auth
- `POST /api/auth/register` — Register a student or mentor account.
- `POST /api/auth/login` — Authenticate and return user profile.
- `POST /api/auth/forgot-password` — Request password reset.

## Mentors & Bookings
- `GET /api/mentors` — List mentors (supports `skill`, `search`, `maxFee`).
- `GET /api/mentors/:mentorId` — Get single mentor profile and services.
- `GET /api/mentors/:mentorId/by-email` — Fetch or create mentor profile by email.
- `GET|PATCH /api/mentors/:mentorId/update` — Update mentor profile & services.
- `GET|PATCH /api/mentors/:mentorId/slots` — Update calendar availability slots (`YYYY-MM-DD · Start - End`).
- `GET /api/mentors/:mentorId/availability?date=YYYY-MM-DD` — Get available & booked slots for a date.
- `GET|POST /api/book-mentor` — Book a mentor session (applies up to 3-use leaderboard reward discount if enabled).
- `GET /api/sessions?status=All|Upcoming|Completed|Cancelled` — List sessions.
- `GET|PATCH /api/sessions/:sessionId/meeting-link` — Set meeting URL and exact session start time.
- `GET|PATCH /api/sessions/:sessionId/complete` — Mark session as completed.
- `GET|PATCH /api/sessions/:sessionId/cancel` — Cancel a session.

## AI Mentor, Wallet & Rewards
- `GET /api/wallet` — Get coin balance, packages, and activity.
- `GET|POST /api/wallet/topup` — Top up coins.
- `GET|POST /api/ai-query` — Ask the AI Mentor (deducts 5 coins).
- `GET /api/ai-chats` — List saved AI chat sessions.
- `GET /api/rewards?userId=...&xp=...&rank=...` — Sync live leaderboard XP/rank and return rewards (`maxUses: 3`, `remainingUses`).

## Payments
- `GET|POST /api/payment/initiate` — Initiate PayHere checkout or demo checkout.
- `POST /api/payment/notify` — PayHere payment webhook handler.
