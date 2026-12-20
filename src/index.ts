import { Hono } from "hono";
import { health } from "./routes/health";
import { bootstrap } from "./routes/api.bootstrap";
import { comments } from "./routes/api.comments";
import { reports } from "./routes/api.reports";
import { config } from "./routes/api.config";
import { preview } from "./routes/api.preview";
import { pageEngagement } from "./routes/api.page-engagement";
import { reactions } from "./routes/api.reactions";
import { votes } from "./routes/api.votes";
import { auth } from "./routes/auth";
import { embed } from "./routes/embed";
import { agents } from "./routes/agents";
import { wellKnown } from "./routes/well-known";
import { iframe, renderShellFromQuery } from "./routes/embed-iframe";
import { admin } from "./routes/admin";
import { telegram } from "./routes/telegram";
import { feed } from "./routes/feed";
import { counts } from "./routes/api.counts";
import { permalink } from "./routes/permalink";
import { subscriptions } from "./routes/api.subscriptions";
import { runDigest } from "./lib/digest";
import { runModeratorDigest } from "./lib/moderator-digest";
import { runTelegramDigest } from "./lib/telegram-digest";
import { runWebhookRetries } from "./lib/webhook";
import { runIpRetention } from "./db/ip-retention";
import { runAuditRetention } from "./db/audit-retention";
import { deleteExpiredPendingCommentSubmissions } from "./db/queries";
import { log, requestLogger } from "./lib/log";
import { corsAndCsrf } from "./lib/cors";
import { jsonBodyLimit } from "./lib/body-limit";
import { requireConfig } from "./lib/require-config";
import { type LocaleVars, localeMiddleware } from "./lib/locale";
import { sessionMiddleware } from "./lib/session";

export type Bindings = {
	DB: D1Database;
	// Named for its original use; the rate limiter moved to the Cache API
	// (see lib/ratelimit.ts) because KV's 1000 writes/day is account-wide and
	// the limiter writes on every allowed request. Today this namespace only
	// holds the optional Workers-AI spam verdict cache. Kept bound so existing
	// deployments need no binding change — same historical reason TREE_CACHE
	// still exists after the response cache moved to the Cache API.
	RATE_LIMITS: KVNamespace;
	OAUTH_STATE: KVNamespace;
	SESSIONS: KVNamespace;
	TREE_CACHE: KVNamespace;
	ANALYTICS?: AnalyticsEngineDataset;
	ENV: string;
	ALLOWED_ORIGINS: string;
	ADMIN_EMAILS: string;
	EDIT_WINDOW_MINUTES: string;
	EMAIL_PROVIDER: string;
	JWT_SECRET: string;
	IP_HASH_SECRET: string;
	TURNSTILE_SITE_KEY: string;
	TURNSTILE_SECRET: string;
	// Challenge signed-in commenters too, not just anonymous ones. Resolved
	// through the settings layer (DB override > env > default false), so the
	// admin Settings page can flip it without a redeploy.
	TURNSTILE_ALWAYS: string;
	// Master toggle for Turnstile. When false, Turnstile is disabled.
	TURNSTILE_ENABLED?: string;
	// Opt-in per-comment inbox confirmation and reversible pause for new OAuth
	// sign-ins. Runtime settings can override these environment defaults.
	COMMENT_EMAIL_CONFIRMATION_ENABLED?: string;
	OAUTH_LOGIN_ENABLED?: string;
	GH_CLIENT_ID: string;
	GH_CLIENT_SECRET: string;
	GOOGLE_CLIENT_ID: string;
	GOOGLE_CLIENT_SECRET: string;
	FACEBOOK_CLIENT_ID: string;
	FACEBOOK_CLIENT_SECRET: string;
	TWITTER_CLIENT_ID: string;
	TWITTER_CLIENT_SECRET: string;
	DISCORD_CLIENT_ID: string;
	DISCORD_CLIENT_SECRET: string;
	OAUTH_CALLBACK_BASE: string;
	RESEND_API_KEY: string;
	EMAIL_FROM: string;
	PUBLIC_BASE_URL: string;
	CANONICAL_URL?: string;
	WEBHOOK_URL: string;
	// Optional GitHub token for the "update available" check on /admin/*
	// (see src/lib/version-check.ts). Unauthenticated GitHub API allows
	// 60 req/hr per IP and Cloudflare egress IPs are shared across colos,
	// so a token raises the cap. Read-only `public_repo` scope is enough.
	GITHUB_TOKEN?: string;
	// Telegram integration (optional; feature is off when unset).
	//   TELEGRAM_BOT_TOKEN      — BotFather token; used to send messages and
	//                             (Phase 2) receive updates. A webhook endpoint
	//                             with adapter=telegram stores the chat id in
	//                             its url column and sends via this token.
	//   TELEGRAM_WEBHOOK_SECRET — shared secret echoed by Telegram in the
	//                             X-Telegram-Bot-Api-Secret-Token header on
	//                             inbound updates; the /telegram route rejects
	//                             any request whose header doesn't match.
	TELEGRAM_BOT_TOKEN?: string;
	TELEGRAM_WEBHOOK_SECRET?: string;
	//   TELEGRAM_BOT_USERNAME   — the bot's @username (without @). Optional;
	//                             when set, the admin Telegram page renders a
	//                             one-tap t.me/<bot>?start=<code> deep link
	//                             instead of manual /start instructions.
	TELEGRAM_BOT_USERNAME?: string;
	// Anti-spam (all optional; each feature opts in when its env var is set).
	SPAM_PROVIDER?: string;
	AKISMET_API_KEY?: string;
	AKISMET_SITE_URL?: string;
	AI?: Ai;
	GEMINI_API_KEY?: string;
	GEMINI_DECISION_MODEL?: string;
	SPAM_LINK_THRESHOLD?: string;
	SPAM_AI_THRESHOLD?: string;
	SPAM_HONEYPOT_MIN_MS?: string;
	SPAM_FIRST_COMMENT_MODERATE?: string;
	SPAM_FORM_TS_SECRET?: string;
	// Operator-editable muted-words list, one term per line. Env-var *default*;
	// a `settings` row overrides at runtime (see src/lib/settings.ts), which is
	// where operators actually maintain it — this exists so a fresh deploy can
	// ship with a list already in place.
	SPAM_BLOCKLIST?: string;
	// Vulnerability-disclosure contact (email or https:// URL) served at
	// /.well-known/security.txt (RFC 9116). Env-var *default*; a `settings` row
	// overrides at runtime (see src/lib/settings.ts). Unset → the route is 404.
	SECURITY_CONTACT?: string;
	// Global ceiling on outbound subscription-confirmation email, counted in D1
	// (src/lib/email-budget.ts). Env-var *default*; a `settings` row overrides at
	// runtime (see src/lib/settings.ts). The windows stay constants — it's the
	// caps operators retune, either upward when a busy post 429s a genuine
	// subscriber or downward to stop before a small mail plan's own daily limit.
	//   CONFIRM_SEND_BURST_MAX — sends allowed per 60s window.
	//   CONFIRM_SEND_DAILY_MAX — sends allowed per 24h window.
	CONFIRM_SEND_BURST_MAX?: string;
	CONFIRM_SEND_DAILY_MAX?: string;
	// Moderator email (src/lib/moderator-digest.ts). Off unless enabled; a
	// `settings` row overrides this env default, same as the other flags.
	//   MODERATOR_EMAIL_ENABLED  — master switch. Default OFF: outbound mail is
	//                              not something an upgrade should start doing.
	//   MODERATOR_NOTIFY_EMAILS  — comma-separated recipients. Unset falls back
	//                              to ADMIN_EMAILS, which is already exactly the
	//                              set of people who can act on the queue; set
	//                              this when the alerts belong somewhere else
	//                              (a shared alias) than the admin accounts.
	MODERATOR_EMAIL_ENABLED?: string;
	MODERATOR_NOTIFY_EMAILS?: string;
	// Set to "1" or "true" to suppress the "Comments by 888echo" attribution
	// rendered under the comment list. Unset = attribution shown.
	BRANDING_HIDDEN?: string;
	// Avatar style for default anonymous/no-avatar users: "random" or DiceBear style name.
	AVATAR_STYLE?: string;
	// Cloudflare usage dashboard (optional). When both are set, /admin/usage
	// surfaces today's Workers / D1 / KV usage vs the free-tier ceilings via
	// Cloudflare's GraphQL Analytics API. Unset → the page shows a setup
	// guide instead of charts and the nav link is hidden.
	//
	// Token scopes required (least-privilege):
	//   - Account.Analytics: Read
	//   - Account.D1: Read
	//   - Account.Workers KV Storage: Read
	CF_API_TOKEN?: string;
	CF_ACCOUNT_ID?: string;
	// Authenticated voting. Both default to enabled. Set to "0" or "false"
	// to disable. Disabling downvotes is a brigading-mitigation switch the
	// operator can flip without redeploy.
	VOTING_ENABLED?: string;
	DOWNVOTES_ENABLED?: string;
	// Per-feature toggles. These are the env-var *defaults*; a row in the
	// `settings` table overrides the matching one at runtime (see
	// src/lib/settings.ts). Comment-level features default ON to preserve
	// existing behavior; the new page-level features default OFF so an
	// upgrade doesn't surface new UI on instances that didn't ask for it.
	COMMENTS_ENABLED?: string;
	REACTIONS_ENABLED?: string;
	PAGE_REACTIONS_ENABLED?: string;
	PAGE_VOTES_ENABLED?: string;
	// Keep deleted comments in the public tree as a placeholder instead of
	// pruning leaf deletions. Default OFF (see src/lib/settings.ts).
	SHOW_DELETED_PLACEHOLDERS?: string;
	// Numeric display settings. Env-var *defaults*; a row in the `settings`
	// table overrides the matching one at runtime (see src/lib/settings.ts).
	//   COMMENTS_PER_PAGE   — top-level threads per initial load + Load-more.
	//   REPLIES_PER_THREAD  — replies shown per parent before "Show N more"; 0 = all.
	//   AUTO_COLLAPSE_DEPTH — replies at depth >= this start collapsed; 0 = never.
	COMMENTS_PER_PAGE?: string;
	REPLIES_PER_THREAD?: string;
	AUTO_COLLAPSE_DEPTH?: string;
	// Thread auto-close. Env-var *defaults*; a `settings` row overrides at
	// runtime (see src/lib/settings.ts). Evaluated lazily at read/write time
	// (no cron). 0 = disabled.
	//   AUTO_CLOSE_DAYS — close a thread this many days after its publish date
	//                     (posts.published_at, else created_at).
	//   AUTO_CLOSE_AT   — close ALL threads at/after this epoch-ms sunset date.
	AUTO_CLOSE_DAYS?: string;
	AUTO_CLOSE_AT?: string;
	// Community auto-collapse (cosmetic, client-side). 0 = disabled.
	//   COMMUNITY_MIN_VOTES      — min total votes before the ratio applies
	//                              (brigading floor).
	//   COMMUNITY_COLLAPSE_RATIO — percent downvotes that folds a comment
	//                              (expandable). Gated on DOWNVOTES_ENABLED.
	COMMUNITY_MIN_VOTES?: string;
	COMMUNITY_COLLAPSE_RATIO?: string;
	// Privacy retention. Env-var *default*; a `settings` row overrides at runtime
	// (see src/lib/settings.ts). 0 = disabled.
	//   IP_HASH_RETENTION_DAYS — clear comments.ip_hash / user_agent and
	//                            reports.reporter_ip_hash once the row is this
	//                            many days old. Swept by the cron; irreversible.
	//                            Does NOT touch anonymous ghost provider_id —
	//                            that column *is* the identity.
	IP_HASH_RETENTION_DAYS?: string;
	//   AUDIT_LOG_RETENTION_DAYS — delete audit_log rows once they are this many
	//                              days old. Swept by the cron; irreversible. The
	//                              sweep refuses below 30 days.
	AUDIT_LOG_RETENTION_DAYS?: string;
	// Locale the widget, feed and notification emails render in when the embed
	// doesn't request one. Env-var *default*; a `settings` row overrides at
	// runtime (see src/lib/settings.ts).
	//
	// `auto` (the default) means "not configured", which lets the host page's
	// `<html lang>` select a locale. An explicit `en` means English regardless
	// of what the page says. Unknown values fall back to `auto`.
	DEFAULT_LOCALE?: string;
	// Order a thread is served in when the embed doesn't ask for one:
	// `new` (default), `old` or `top`. Env-var *default*; a `settings` row
	// overrides at runtime (see src/lib/settings.ts).
	//
	// `top` needs voting enabled to mean anything and is coerced to `new`
	// without it. Unknown values fall back to `new`.
	DEFAULT_SORT?: string;
	// Optional: atomic, cross-colo-accurate rate limiting via a Durable
	// Object. Unbound (the default) leaves the limiter on the edge Cache API —
	// see docs/ANTISPAM.md § "Rate-limit accuracy" for what that costs.
	//
	// Deliberately not a `string`: scripts/bindings.ts classifies by exact type
	// name and skips anything it doesn't recognise, so this stays out of the
	// config registry and the release manifest — the same treatment `AI?: Ai`
	// gets. Adding it as a string would drag the whole config/manifest
	// pipeline in for a binding that has no string value to validate.
	RATE_LIMIT_DO?: DurableObjectNamespace;
};

/**
 * Durable Object class export. Wrangler resolves `class_name` in
 * `[[durable_objects.bindings]]` against the entry module's exports, so this
 * has to be re-exported here even though nothing in the app imports it.
 */
export { RateLimitShard } from "./lib/ratelimit-shard";

const app = new Hono<{ Bindings: Bindings; Variables: LocaleVars }>();

app.use("*", requestLogger());

// Fail-closed guard against a misconfigured deployment serving with
// ENV=dev: that value relaxes cookie attributes (drops Secure, switches
// from SameSite=None to Lax) and bypasses the Origin allowlist on
// state-changing routes. Wrangler's `dev` workflow is the only intended
// caller; if ENV=dev ever leaks into a non-local host, refuse to serve
// so the operator sees the misconfiguration instead of silently weakened
// security. Response body is intentionally empty — telling a probing
// attacker "this server is in dev mode" is itself a leak.
const isLocalDevHost = (host: string): boolean => {
	if (
		host === "localhost" ||
		host === "::1" ||
		host === "[::1]" ||
		host === "host.docker.internal"
	) {
		return true;
	}
	// Whole 127/8 loopback range, not just .0.0.1 — operators bind to
	// 127.0.0.2 etc. for isolated dev instances.
	if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
	// RFC 6761 reserved local TLDs.
	if (host.endsWith(".localhost") || host.endsWith(".local")) return true;
	if (host.endsWith(".test")) return true;
	return false;
};
app.use("*", async (c, next) => {
	if (c.env.ENV === "dev") {
		const host = new URL(c.req.url).hostname;
		if (!isLocalDevHost(host)) {
			log.error("ENV=dev on non-local host; refusing to serve", { host });
			return c.body(null, 500);
		}
	}
	await next();
});

// Refuse to serve a deployment that's missing a secret nothing works without.
// Placed here so it fires before any route, cache lookup or D1 query. See
// src/lib/require-config.ts for which secrets qualify and why Turnstile isn't
// one of them.
app.use("*", requireConfig());

// Global security headers. Cheap to set and shrinks the attack surface
// independent of which route serves the response. Admin's stricter CSP
// in src/routes/admin.ts is set after this and is not affected.
//   - HSTS: a year-long preload-eligible policy. Harmless on
//     localhost (browsers ignore on non-HTTPS hosts).
//   - Referrer-Policy / Permissions-Policy: minimize cross-site leakage
//     and disable invasive opt-out features.
//   - X-Content-Type-Options: belt-and-braces against MIME sniffing on
//     served JSON/JS.
//   - X-Frame-Options: DENY everywhere except /embed/*, which is the
//     iframe surface host sites legitimately frame. /embed.js (the
//     script bundle) lives at the root, not under /embed/, so it
//     correctly gets DENY (scripts aren't framable anyway).
//     The skip cannot be narrowed further: XFO has no allowlist form
//     (ALLOW-FROM is dead in every current browser), so DENY here would
//     break the feature outright. Those routes instead emit their own
//     CSP frame-ancestors built from ALLOWED_ORIGINS — see
//     src/routes/embed-iframe.ts. Setting both would be worse than
//     setting one: browsers disagree on which wins.
app.use("*", async (c, next) => {
	await next();
	c.header("strict-transport-security", "max-age=63072000; includeSubDomains; preload");
	c.header("referrer-policy", "no-referrer");
	c.header(
		"permissions-policy",
		"interest-cohort=(), browsing-topics=()",
	);
	c.header("x-content-type-options", "nosniff");
	if (!c.req.path.startsWith("/embed/")) {
		c.header("x-frame-options", "DENY");
	}
});

// Body size cap, ahead of every route that parses one. Registered globally
// rather than per-surface so a new route can't be added without it; requests
// with no body fall straight through. See src/lib/body-limit.ts for the
// import-route exemptions and why they're keyed on path, not content-type.
app.use("*", jsonBodyLimit());

app.use("/api/*", corsAndCsrf());
app.use("/api/*", sessionMiddleware());
// Resolves ?lang= / ?hl= into c.get("locale") and c.get("t"). Cheap and
// allocation-light, so it runs for the whole API surface rather than being
// wired per-route — an error body that misses the caller's locale is exactly
// the case the widget renders verbatim.
app.use("/api/*", localeMiddleware());

app.route("/api/v1/health", health);
// The widget's mount call — everything /config, /auth/me, /comments,
// /page-engagement and /subscribe/mine would have answered, in one invocation.
// Additive: all five remain mounted below and still work.
app.route("/api/v1/bootstrap", bootstrap);
app.route("/api/v1/comments", comments);
app.route("/api/v1/comments", reports);
app.route("/api/v1/reactions", reactions);
app.route("/api/v1/page-engagement", pageEngagement);
app.route("/api/v1/votes", votes);
app.route("/api/v1/config", config);
app.route("/api/v1/preview", preview);
app.route("/api/v1/counts", counts);
app.route("/api/v1/subscribe", subscriptions);
app.route("/api/v1/auth", auth);
app.route("/feed", feed);
app.route("/c", permalink);
app.route("/", embed);
app.route("/", agents);
app.route("/", wellKnown);
// `/embed` would miss the `/embed/` prefix the header middleware above keys
// X-Frame-Options off, so send it to `/embed/` (as Static Assets does) rather
// than serve a page that carries both XFO DENY and frame-ancestors.
app.get("/embed", (c) => {
	const u = new URL(c.req.url);
	return c.redirect(`/embed/${u.search}`, 307);
});
app.get("/embed/", renderShellFromQuery);
app.route("/embed", iframe);
app.route("/admin", admin);
// Top-level (outside /api/*) so it bypasses corsAndCsrf + sessionMiddleware;
// the route authenticates via the Telegram secret-token header instead.
app.route("/telegram", telegram);

const ROOT_HOME_HTML = `<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title>888echo — 主權邊緣留言與討論引擎</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #090d16;
      --card-bg: #161d2c;
      --card-border: rgba(255, 255, 255, 0.08);
      --fg: #f1f5f9;
      --fg-muted: #94a3b8;
      --accent: #3b82f6;
      --accent-hover: #2563eb;
      --btn-sec-bg: rgba(255, 255, 255, 0.06);
      --btn-sec-hover: rgba(255, 255, 255, 0.12);
    }
    @media (prefers-color-scheme: light) {
      :root {
        color-scheme: light;
        --bg: #f8fafc;
        --card-bg: #ffffff;
        --card-border: rgba(15, 23, 42, 0.08);
        --fg: #0f172a;
        --fg-muted: #475569;
        --accent: #2563eb;
        --accent-hover: #1d4ed8;
        --btn-sec-bg: rgba(15, 23, 42, 0.05);
        --btn-sec-hover: rgba(15, 23, 42, 0.1);
      }
    }
    ::selection { background: rgba(59, 130, 246, 0.25); color: var(--fg); }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--fg);
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1.5rem;
      line-height: 1.6;
    }
    .card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 14px;
      box-shadow: 0 20px 40px -16px rgba(0, 0, 0, 0.28);
      width: 100%;
      max-width: 460px;
      padding: 2.5rem 2rem;
      text-align: center;
    }
    h1 { font-size: 1.85rem; font-weight: 700; letter-spacing: -0.02em; }
    p { font-size: 0.94rem; color: var(--fg-muted); margin-top: 0.6rem; }
    .actions {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      margin-top: 1.75rem;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.5rem;
      width: 100%;
      padding: 0.8rem 1.25rem;
      font-size: 0.95rem;
      font-weight: 600;
      border-radius: 9px;
      text-decoration: none;
      transition: background-color 0.15s ease, border-color 0.15s ease;
    }
    .btn:focus-visible, .links a:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .btn-primary { background: var(--accent); color: #fff; }
    .btn-primary:hover { background: var(--accent-hover); }
    .btn-secondary {
      background: var(--btn-sec-bg);
      color: var(--fg);
      border: 1px solid var(--card-border);
    }
    .btn-secondary:hover { background: var(--btn-sec-hover); }
    .links {
      margin-top: 1.75rem;
      font-size: 0.82rem;
      color: var(--fg-muted);
      display: flex;
      justify-content: center;
      gap: 0.85rem;
      flex-wrap: wrap;
    }
    .links a { color: var(--accent); text-decoration: none; }
    .links a:hover { text-decoration: underline; }
    @media (prefers-reduced-motion: reduce) {
      .btn { transition: none; }
    }
  </style>
</head>
<body>
  <main class="card">
    <h1>888echo</h1>
    <p>構建於 Cloudflare Workers、D1 與 KV 之上的自託管邊緣留言與討論引擎。</p>
    <div class="actions">
      <a class="btn btn-primary" href="/admin/login">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></svg>
        管理員登入（Passkey / Email 驗證碼）
      </a>
      <a class="btn btn-secondary" href="/admin">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/></svg>
        前往管理後台
      </a>
    </div>
    <div class="links">
      <a href="/api/v1/health">服務狀態檢查</a>
      <span aria-hidden="true">·</span>
      <a href="https://github.com/tbdavid2019/888echo" target="_blank" rel="noopener">GitHub 專案倉庫</a>
    </div>
  </main>
</body>
</html>`;

app.get("/", (c) => c.html(ROOT_HOME_HTML));

app.notFound((c) => c.json({ error: "not_found" }, 404));

app.onError((err, c) => {
	log.error("unhandled.error", {
		error: err.message,
		stack: err.stack,
	});
	return c.json({ error: "internal_error" }, 500);
});

// Cron entry — wired in wrangler.toml under [triggers].crons.
// We export the worker as a fetch+scheduled object so Cloudflare's
// scheduler can call us. The fetch handler is the Hono app; the
// scheduled handler kicks off a single digest pass.
export default {
	fetch: app.fetch,
	scheduled: async (
		_event: ScheduledEvent,
		env: Bindings,
		ctx: ExecutionContext,
	): Promise<void> => {
		// Independent passes per cron tick. Each gets its OWN waitUntil so a
		// slow pass can't starve the others, and its OWN catch so a throw in
		// one never skips the rest or surfaces as an unhandled rejection
		// (issue #16). The Telegram digest self-gates to once/day internally;
		// running it every tick just lets it decide when it's due.
		ctx.waitUntil(
			runDigest(env).catch((err) => {
				log.error("scheduled.digest", { error: String(err) });
			}),
		);
		// Moderator mail. Self-gates on the moderator_email_enabled flag and on
		// email being configured at all, so on most instances this is one cached
		// settings read per tick and nothing else.
		ctx.waitUntil(
			runModeratorDigest(env).catch((err) => {
				log.error("scheduled.moderator_digest", { error: String(err) });
			}),
		);
		ctx.waitUntil(
			runWebhookRetries(env).catch((err) => {
				log.error("scheduled.webhook_retries", { error: String(err) });
			}),
		);
		ctx.waitUntil(
			runTelegramDigest(env).catch((err) => {
				log.error("scheduled.telegram_digest", { error: String(err) });
			}),
		);
		// Privacy retention. No-ops unless IP_HASH_RETENTION_DAYS (or its
		// settings row) is set — off by default, so this costs one cached
		// settings read per tick on an instance that hasn't opted in.
		ctx.waitUntil(
			runIpRetention(env).catch((err) => {
				log.error("scheduled.ip_retention", { error: String(err) });
			}),
		);
		// Same deal for the audit log, and for the same reason it's separate:
		// pruning moderation history is a different retention decision from
		// clearing hashed IPs, so it gets its own dial and its own pass.
		ctx.waitUntil(
			runAuditRetention(env).catch((err) => {
				log.error("scheduled.audit_retention", { error: String(err) });
			}),
		);
		// Unconfirmed comment bodies and inbox addresses are short-lived private
		// data. The confirmation token expires after 24 hours; this pass removes
		// expired candidates independently of the other retention jobs.
		ctx.waitUntil(
			deleteExpiredPendingCommentSubmissions(env.DB).catch((err) => {
				log.error("scheduled.pending_comment_retention", {
					error: String(err),
				});
			}),
		);
	},
};
