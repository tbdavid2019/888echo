# Changelog

All notable changes to this forked deployment of **Garrul** (`tbdavid2019/Garrul`) are documented in this file.

## [2.52.0-fork.3] - 2026-12-14

### Added
- **DiceBear Avatar Picker & Deterministic Avatars**:
  - Restored `dicebearAvatarUrl` in `src/lib/identicon.ts` and `AVATAR_STYLE` environment binding (`src/index.ts`, `wrangler.toml`) to provide curated DiceBear 9.x SVG avatars with inline SVG identicon fallback.
  - Updated `src/routes/api.comments.ts` to validate (`DICEBEAR_AVATAR_RE`) and persist custom DiceBear `avatar_url` selections for anonymous commenters while retaining `avatar_svg` fallback.
  - Added interactive DiceBear avatar preview and dice reroll picker (`.gr-avatar-picker`, `.gr-avatar-dice`) to top-level and reply composers in `src/widget/embed.ts` and `src/widget/styles.css`, with persistence in `src/widget/author.ts` (`readAvatar` / `rememberAvatar`) and localized labels (`w.avatar.reroll`).
  - Added unit and integration tests in `tests/identicon.test.ts`, `tests/comments-avatar.test.ts`, `tests/widget-author.test.ts`, and `tests/widget-styles.test.ts`.

## [2.52.0-fork.2] - 2026-12-14

### Added
- **Admin Passkey & Email OTP Login (`/admin/login`)**:
  - Added passwordless admin login portal supporting **FIDO2 / WebAuthn Passkeys** (Touch ID / Face ID / Windows Hello / security keys, supporting both `ES256` and `RS256` SPKI verification in `src/lib/passkey.ts`) with **Email 6-digit OTP fallback** (`POST /admin/api/login/email-code/send` & `verify`) for emails listed in `ADMIN_EMAILS`.
  - Added `/admin/passkeys` management UI (`src/routes/admin/passkeys.ts`) in the admin System sidebar to bind, inspect, and delete Passkeys using CSP-compliant external JavaScript (`/admin/passkeys/app.js`).
  - Added `/admin/logout` (`GET` & `POST`) and sidebar footer sign-out button, plus direct `/admin/login` link on 401 unauthorized responses.
  - Added D1 migration `0038_admin_login_passkeys.sql` (`admin_passkeys` and `admin_login_codes` tables) and unit/integration tests (`tests/passkey.test.ts`, `tests/admin-login-passkeys.test.ts`).

## [2.52.0-fork.1] - 2026-12-14

### Changed
- Updated `repository.url` in `package.json` from `https://github.com/KingPin/Garrul` to `https://github.com/tbdavid2019/Garrul` so `scripts/build-version.ts` (`REPO_OWNER` / `REPO_NAME`) and `/admin/about` release checks point to the fork repository.
- Updated root route (`GET /` in `src/index.ts`) and Atom feed generator (`src/routes/feed.ts`) to dynamically derive the repository URL from `REPO_OWNER` / `REPO_NAME` (`src/lib/version.gen.ts`).
