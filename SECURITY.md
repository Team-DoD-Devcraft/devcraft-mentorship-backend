# Security Policy

## Reporting a Vulnerability (Private Only)

Never open a public GitHub issue for security vulnerabilities or leaked secrets.
Report vulnerabilities privately via GitHub **Security -> Advisories -> Report a vulnerability** (Private Vulnerability Reporting) or contact the repository Owners directly.

## Current Security Notes

- This service is currently a mock-data scaffold without authentication middleware and is **not** wired into production Docker Compose yet.
- Security CI enforces secret-hygiene scanning and blocking `npm audit --omit=dev --audit-level=high`.
