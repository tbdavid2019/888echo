# 888echo Changelog

All notable changes to the **888echo** sovereign edge comment & discussion engine are documented in this file.

---

## [Unreleased]

### 🔒 Security, CSP & Multi-Site Audit Fixes (Impeccable + EGM Review)
- **Fixed CSP-Blocked Inline Handlers & XSS (`src/admin-ui/layout.ts`, `src/routes/admin-passkeys.ts`)**: Replaced inline `onchange=` on the sidebar Site Switcher with Alpine `@change`, and replaced inline `onclick="deletePasskey(...)"` (which was both blocked by `ADMIN_CSP` and vulnerable to JS string breakout via HTML-decoded quotes) with `data-passkey-*` attributes and a delegated listener in `/admin/passkeys/app.js`.
- **Passkey Verification Hardening (`src/lib/passkey.ts`, `src/routes/admin-passkeys.ts`, `src/routes/admin-login.ts`)**: Added ASN.1 DER bounds checking and WebAuthn `signCount` rollback protection, restricted registration to ES256 (`-7`) matching actual verification, required non-empty `publicKeySpki`, skipped spurious `passkey.delete` audit rows when no row was deleted, and verified `role === "admin"`.
- **Email OTP & Challenge Hardening (`src/routes/admin-login.ts`)**: Switched OTP generation from `Math.random()` to CSPRNG (`crypto.getRandomValues` with rejection sampling), made attempt counting atomic (`WHERE attempts < 5`), stopped overwriting an already-bound `owner` email on multi-admin login, stopped logging plaintext admin emails, removed the hardcoded `notifications@garrul.com` sender fallback, and added Cache-API rate limiting on `/api/login/passkey/challenge`, `/api/login/passkey/verify`, and Email OTP endpoints.
- **Multi-Site Cache, Iframe, CORS & Admin Route Fixes (`src/lib/sites.ts`, `src/routes/embed-iframe.ts`, `src/lib/cors.ts`, `src/routes/admin.ts`, `src/admin-ui/pages/audit.ts`, `src/db/queries.ts`, `src/admin-ui/pages/webhooks.ts`)**: Fixed the inflight `clearSitesCache()` race in `getCachedSites`, warmed registered sites asynchronously in `/embed/turnstile-frame` and `/embed/:slug` (allowing framing/height `postMessage` without widening `?api=`), required `https:` for registered site domains in production CORS and allowed `x-888echo-site`/`x-site-id` headers, tightened `safeAdminReturn`, expanded `POST_SLUG_RE` to allow multi-site `${site_id}::${slug}` thread closing, shared `AUDIT_TARGET_KINDS` across `admin.ts` and `audit.ts`, scoped `adminOldestPending`/`adminSpamRate`/`adminCommentsByHost` by `siteId`, and wired `site_id` through webhook create/update APIs and admin UI.
- **Passkey Registration `clientDataJSON` Verification (`src/lib/passkey.ts`, `src/routes/admin-passkeys.ts`)**: Verified `type === "webauthn.create"`, `challenge`, `origin`, and valid ECDSA P-256 SPKI key on Passkey registration.
- **Admin UI Localization & Escaping (`src/admin-ui/components/reply-composer.ts`, `src/admin-ui/components/host-filter.ts`, `src/admin-ui/components/moderator-notes.ts`, `src/admin-ui/pages/queue.ts`, `src/admin-ui/pages/settings.ts`, `src/admin-ui/pages/saved-replies.ts`, `src/admin-ui/pages/operator.ts`, `src/admin-ui/pages/telegram.ts`, `src/admin-ui/pages/usage.ts`, `src/admin-ui/pages/subscriptions.ts`, `src/admin-ui/pages/audit.ts`, `src/admin-ui/pages/comment-detail.ts`)**: Localized reply composer, host filter, queue rows/shortcuts/modals/toasts, settings reaction-chip aria labels, saved replies hints/errors, and operator import messages for `zh-Hant`; switched operator confirm dialogs and Telegram deep link to `jsLiteral`/`jsLiteralRaw`; added `encodeURIComponent` on fetch ID segments; and aligned remaining `Garrul` UI copy to `888echo`.
- **Google Gemini Decisions API Spam Classifier (`src/lib/spam/decision.ts`, `src/lib/spam/index.ts`, `src/index.ts`, `src/db/queries.ts`, `src/routes/api.comments.ts`, `src/admin-ui/components/spam-summary.ts`, `scripts/config-registry.ts`, `.env.example`, `tests/spam-decision.test.ts`)**: Replaced the legacy `clef` / OpenAI fallback endpoints with Google's native Decisions API (`POST https://generativelanguage.googleapis.com/v1beta/decisions`, default model `gemini-decision-2`, header `x-goog-api-key`, `noul` probability scoring via `instructions`, 5s timeout, fail-open). Added `GEMINI_API_KEY` and `GEMINI_DECISION_MODEL` to the config registry, generated example/manifest files, and created `.env.example` with placeholders only. `SPAM_PROVIDER="decision"` (alias `"gemini"`) is supported alongside `akismet` and `workers-ai`. (Verified live against `/v1beta/decisions`: removed unsupported `criteria.{true,false}` keys in favor of `instructions`.)

### 🎨 Impeccable UI, Accessibility & Docs Polish
- **Theme, Contrast & Reduced Motion (`src/admin-ui/styles.ts`, `src/widget/styles.css`, `src/index.ts`, `src/routes/admin-login.ts`, `src/admin-ui/pages/sites.ts`, `src/admin-ui/pages/queue.ts`)**: Added `color-scheme`, `::selection`, and `prefers-reduced-motion` rules in admin CSS (and stopped dice-spin/hover scale under reduced motion in the widget); fixed undefined `--bad-bg` (in Sites modal) and `--accent-subtle` (in Queue badge); themed Sites modal inputs for dark mode with `role="dialog"`, `aria-modal="true"`, Escape-to-close, `id`/`for` labels, `encodeURIComponent`, and full `LOCALES` options; updated `document.documentElement.lang` on iframe locale switches.
- **Admin Layout, Portal & Page Polish (`src/admin-ui/layout.ts`, `src/routes/admin-passkeys.ts`, `src/index.ts`, `src/routes/admin-login.ts`, `src/admin-ui/pages/users.ts`, `src/admin-ui/pages/comment-detail.ts`, `src/admin-ui/pages/about.ts`, `src/admin-ui/pages/dashboard.ts`)**: Dynamic `<html lang>` and localized update banner/hamburger/passkeys page, preserved query strings on language switch, removed root-portal kicker badge and raw emojis in favor of SVG icons, added `<form>` Enter-submit and `role="alert"` on `/admin/login`, surfaced failed Ban/Unban errors via toast in Users list, made IP-hash siblings collapsible heading keyboard-accessible, fixed `"spamd"` toast typo, and repaired stale `Garrul`/`README.zh-Hant.md` links.
- **Security Policy, License Notice & Documentation (`SECURITY.md`, `NOTICE`, `README.md`, `README.zh-Hant.md`, `INSTALL.md`, `CHANGELOG.md`)**: Repointed vulnerability reporting in `SECURITY.md` from `KingPin/Garrul` to `tbdavid2019/888echo`, replaced Apache-2.0 boilerplate in `NOTICE` with AGPL-3.0-or-later prose, standardized `AGPL-3.0-or-later` and `Email OTP` wording, removed non-existent `Next.js` starter mention, and aligned `INSTALL.md` branding/setup references.

### 🌐 Auto Browser Language Detection for Widget
- **Browser Language Fallback (`?bl=`) (`src/widget/embed.ts`, `src/widget/boot.ts`, `src/widget/locale-match.ts`, `src/i18n/negotiate.ts`)**: When `data-lang` is omitted or `"auto"` and no manual switcher preference is saved, the widget sends ordered browser preferences (`navigator.languages` via `?bl=`) negotiated after explicit `data-lang` and operator `default_locale`, and before `<html lang>` (`?hl=`).
- **Scoped Language Storage & RTL Direction Reset (`src/widget/embed.ts`, `src/routes/embed-iframe.ts`, `src/widget/frame.ts`, `src/admin-ui/pages/sites.ts`)**: Scoped manual language storage per API/site origin (with one-time legacy `888echo:lang` adoption on script-tag embeds and in-memory fallback for un-URL'd iframes), reset iframe `dir` when switching away from RTL locales, added `auto` option to Admin Sites locale selector (inherited cleanly in `/api/v1/bootstrap` & `/api/v1/config`), and updated the widget attribution link to `https://github.com/tbdavid2019/888echo`.

### ✨ Admin Entry & Passkey Discovery UX
- **Root Portal Landing Page (`GET /`)**: Replaced plain-text root response with a dark/light responsive `888echo` landing page featuring direct entry buttons to `/admin/login` (Passkey / Email 2FA) and `/admin`, plus updated repository link (`https://github.com/tbdavid2019/888echo`).
- **Seamless Admin Login Redirect (`/admin/*`)**: Unauthenticated browser `GET` requests (`Accept: text/html`) to `/admin` routes now redirect (`302`) directly to `/admin/login` instead of stopping at a 401 gate page, while API/non-HTML callers continue receiving `401 {"error":"not_authenticated"}`.

### 🏷️ Installer & Template Naming Alignment (`888echo`)
- **Default Worker & Resource Names**: Updated `wrangler.example.toml`, `scripts/bindings.ts`, `scripts/setup.sh`, `scripts/build-config.ts`, `scripts/config-registry.ts`, `scripts/build-version.ts`, `release-manifest.json`, `INSTALL.md`, and `package.json` repository URL so fresh installations default to Worker `888echo`, D1 database `888echo-db`, Analytics dataset `888echo_events`, and `<div id="888echo">`.
- **GitHub Homepage (`README.md` & `README.zh-Hant.md`)**: Updated repository links, clone instructions, badges, and branding references from `Garrul` to `888echo`, and documented the `/` portal and `/admin` → `/admin/login` redirect.

---

## [2.41.0] - 2026-11-10 — *The 888echo Genesis Release*

### 🚀 Rebranding & Ecosystem Convergence
- **Forked & Rebranded to 888echo**: Official bifurcation from upstream Garrul into **888echo**, a dedicated pillar within the 888 sovereign edge ecosystem (`888echo`, `888box`, `888a2a`, `888quant`).
- **Autonomous Release Tracking**: Repointed package repository and upgrade checking from upstream `KingPin/Garrul` to `https://github.com/tbdavid2019/Garrul`, eliminating stale upstream release banners and aligning with custom release cadence.
- **Unified Brand Surface**: Updated all administrative page titles, headings, about information, Atom generator tags, webhook signatures, and email headers to `888echo`.

### 🔐 Zero-Trust Admin Authentication & Passkey Portal
- **Direct Admin Login Portal (`/admin/login`)**:
  - Implemented standalone passwordless authentication portal with dark/light auto-theme support.
  - Built-in **Passkey (WebAuthn / FIDO2 / Touch ID / Face ID)** login utilizing native Web Crypto ECDSA P-256 (`ES256`) with replay-attack-resistant challenge validation in Cloudflare KV.
  - Implemented **Email 6-digit OTP verification codes** with 10-minute expiry, automatic 5-attempt rate-limiting, and SHA-256 code hashing for administrators registered in `ADMIN_EMAILS`.
- **Passkey Hardware Device Management (`/admin/passkeys`)**:
  - Added dedicated administrator interface to register, rename, inspect, and revoke Passkeys / Touch ID / Face ID / YubiKeys.
  - Zero-dependency client & server WebAuthn cryptography implementation (`src/lib/passkey.ts`).
- **Database Schema Migration (`0035_admin_login_passkeys.sql`)**:
  - Added tables `admin_passkeys` and `admin_login_codes` with indices for fast credential lookups and expiry enforcement.

### 🛡️ Moderation & Dual-Backup Notifications
- **Discord Webhook Dual-Backup Moderation**:
  - Added real-time notification alerts forwarded directly to Discord channels upon comment submission requiring administrative review.
  - Discord embeds feature rich metadata, author info, post titles, direct moderation queue links, and status tags.
- **AI Classification Decoupling**:
  - Removed third-party `clef` AI spam dependencies in favor of Cloudflare edge-native heuristics and Turnstile validation.

### 🧭 Navigation & Admin UX Enhancements
- **Consolidated Integrations Sidebar**:
  - Reorganized administrative navigation by introducing a unified **INTEGRATIONS** section grouping **Webhooks** and **Telegram** bot settings together for clarity.
- **Admin Logout Feature**:
  - Added dedicated `/admin/logout` endpoint (`GET` & `POST`) executing immediate server-side session revocation (`destroySession`) and cookie purge.
  - Added interactive logout icon button with user confirmation prompt in the admin sidebar footer.
- **Access Denied Smart Recovery**:
  - Redesigned the 401 unauthorized / session-expired barrier page to provide a direct, one-click button redirecting to `/admin/login`.

### 📜 License & Governance
- **Migrated to GNU Affero General Public License v3.0 (AGPL-3.0)**:
  - Transitioned project license from Apache-2.0 to **GNU Affero General Public License v3.0 (AGPL-3.0)** across `LICENSE`, `package.json`, `README.md`, `README.zh-Hant.md`, and project documentation.
  - Ensures network copyleft protection and first-party software sovereignty for self-hosted edge instances.

### 🌐 Multi-Language Switching & Traditional Chinese (繁體中文) Supercharge
- **Admin Console 100% Full-Coverage Traditional Chinese Localization**:
  - **Settings (`/admin/settings`)**: Localized all tabs (Features, Display, Moderation, Configuration), feature switches, numeric parameters, sort options, muted word blocklists, reserved names, and deploy variables.
  - **Telegram (`/admin/telegram`)**: Localized bot configuration status, one-time link code generation, and daily digest alerts.
  - **Webhooks (`/admin/webhooks`)**: Localized webhook endpoint listings, HMAC secret generation, and event subscription forms.
  - **Comment Details (`/admin/comments/:id`)**: Localized comment metadata, report inspect panels, moderation notes, and bulk actions.
  - **User Details (`/admin/users/:id`)**: Localized user audit trails, role administration, JSON export, and GDPR right-to-be-forgotten personal data erasing.
  - **Usage Dashboard (`/admin/usage`)**: Localized Workers requests, D1 read/writes, KV namespace ops, and Workers AI neuron telemetry.
  - Backward-compatible `isZh: boolean = false` design ensuring zero regressions across all 3,412 unit and integration tests.
- **Admin UI Language Switcher (`/admin/set-lang`)**:
  - Added dedicated toggle button (`🌐 繁中 / EN`) in the admin sidebar footer.
  - Switches navigation sections (`內容審核`, `營運管理`, `整合服務`, `系統維運`, `說明與支援`), navigation links, role badges (`管理員`, `審核員`), and shortcuts help into native Traditional Chinese.
  - Automatically remembers preference via `888echo_admin_lang` cookie and `Accept-Language` detection.
- **Widget In-Place Language Switcher**:
  - Added interactive language toggle (`🌐 繁體中文 / English`) directly in the comment widget footer.
  - Allows site visitors to toggle language instantly without page reload, remembering their choice in `localStorage`.
- **100% Traditional Chinese (`zh-Hant`) Localization Coverage**:
  - Completed all 37 previously missing server strings in `src/i18n/zh-Hant.ts` (API validation errors, rate limit warnings, Turnstile hints, Telegram bot operator interactions).
  - Both server (`84/84`) and widget (`120/120`) tables for `zh-Hant` now achieve full 100% translation coverage.

### 🌐 System-Level Multi-Site & Multi-Domain Architecture (多 Domain 站台架構)
- **First-Class Site Management Entity (`/admin/sites`)**:
  - Introduced `sites` table (`0036_multi_site_architecture.sql`) with full administrative CRUD API (`/admin/api/sites`).
  - Supports custom domain binding, display names, default locale (`zh-Hant`, `en`, etc.), anonymous commenting policy toggle, and auto-close discussion windows per site.
- **Dynamic CORS & Origin Authorization**:
  - Registered site domains are dynamically synchronized into CORS preflight and Origin security gates without requiring edits to `ALLOWED_ORIGINS` in `wrangler.toml` or Worker redeployment.
- **Cross-Domain Thread & Slug Isolation**:
  - Automatically isolates post threads across domains (`${site_id}::${raw_slug}`), preventing slug collisions between different websites (e.g. `news2.david888.com/welcome` vs `blog.david888.com/welcome`).
  - Completely transparent to frontend embeds: API JSON responses strip internal prefixes so client widgets receive clean user-facing slugs.
  - Seamlessly adopts legacy posts when accessed under a registered domain without data loss.
- **Admin UI Global Site Switcher**:
  - Added persistent Site Switcher dropdown in the admin sidebar, allowing operators to switch between "All Sites" and specific registered domains with instant Dashboard metrics and Queue filtering.
- **Site-Scoped Webhooks & Alert Routing**:
  - Outbound webhooks (Discord, Slack, generic) can be bound to specific sites or remain global, ensuring notifications reach the right team channels.

### 🔌 Seamless Embed Backward Compatibility
- **Dual Container Target Support**:
  - `embed.js` now natively checks `document.getElementById("888echo") ?? document.getElementById("garrul")`.
  - All existing site embeds using `<div id="garrul">` continue to mount and function with zero code changes required.
  - New installations can use `<div id="888echo">`.
  - Updated widget powered-by attribution to link directly to `888echo`.

---

## [2.40.x] and Prior
- Foundation upstream architecture built on Cloudflare Workers, D1 SQLite, KV caching, Turnstile challenges, and Shadow-DOM isolated embeds.
