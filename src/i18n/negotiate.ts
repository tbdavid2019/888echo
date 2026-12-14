/**
 * Locale negotiation.
 *
 * Precedence, most specific first:
 *
 *   1. `?lang=` — explicit. Comes from the reader's manual footer toggle (when
 *      persisted), `data-lang` on the mount element, or the iframe route's
 *      query param.
 *   2. The operator's `default_locale` setting (site-level or global), when
 *      explicitly set (anything other than `"auto"`).
 *   3. `?bl=` — comma-separated ordered browser language preferences
 *      (`navigator.languages`), consulted only when neither `data-lang` nor
 *      the operator's `default_locale` pins a locale.
 *   4. `?hl=` — the host page's `<html lang>`, forwarded by the widget as a
 *      *hint*. Only `source`/`reviewed` locales may be selected this way;
 *      machine-seeded translations require (1) or (3).
 *   5. English.
 */
import { matchLocaleIn } from "../widget/locale-match";
import { FALLBACK_LOCALE, LOCALES, isAutoSelectable } from "./index";

/**
 * Sentinel for "operator has not chosen" — deliberately not a valid tag, so it
 * simply fails to match and negotiation continues to the next source.
 */
export const AUTO_LOCALE = "auto";

/**
 * Match a raw tag against the registry: exact first, then the primary subtag,
 * so `de-DE` and `de-AT` both land on `de`. The matching itself lives in
 * src/widget/locale-match.ts so the static iframe shell can run the same rules
 * in the browser.
 *
 * The registry is read on every call rather than snapshotted: a test harness
 * registers locales after module load, and a lookup that can disagree with
 * the registry it is derived from is not worth the microseconds.
 *
 * Returns undefined rather than a default so callers can tell "no match" from
 * "matched English" — negotiation needs that distinction to fall through.
 */
export const matchLocale = (raw: string | null | undefined): string | undefined =>
	matchLocaleIn(Object.keys(LOCALES), raw);

export interface LocaleSources {
	/** `?lang=` — explicit per-embed or manual reader choice. */
	readonly requested?: string | null | undefined;
	/** The operator's `default_locale` setting (may be the `auto` sentinel). */
	readonly operatorDefault?: string | null | undefined;
	/** `?bl=` — ordered comma-separated browser preferences (`navigator.languages`). */
	readonly browser?: string | null | undefined;
	/** `?hl=` — host page `<html lang>`. Hint only; auto-selectable locales. */
	readonly hostPage?: string | null | undefined;
}

const MAX_BROWSER_TAGS = 8;

const matchBrowserList = (raw: string | null | undefined): string | undefined => {
	if (typeof raw !== "string" || !raw.trim()) return undefined;
	for (const part of raw.split(",", MAX_BROWSER_TAGS)) {
		const matched = matchLocale(part);
		if (matched) return matched;
	}
	return undefined;
};

export const resolveLocale = (sources: LocaleSources): string => {
	const explicit = matchLocale(sources.requested);
	if (explicit) return explicit;

	const operator = matchLocale(sources.operatorDefault);
	if (operator) return operator;

	const browser = matchBrowserList(sources.browser);
	if (browser) return browser;

	const hint = matchLocale(sources.hostPage);
	if (hint && isAutoSelectable(hint)) return hint;

	return FALLBACK_LOCALE;
};
