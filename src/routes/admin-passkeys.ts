/**
 * Admin Passkey Management: register, list, and delete FIDO2/Touch ID/Face ID Passkeys.
 */

import { Hono } from "hono";
import type { Bindings } from "../index";
import { adminInsertAudit, getUser, type User } from "../db/queries";
import { generateChallenge, verifyPasskeyRegistration } from "../lib/passkey";
import { readSession } from "../lib/session";
import { ulid } from "../lib/ulid";
import { escapeHtml } from "../admin-ui/escape";
import { icon } from "../admin-ui/icons";

export const adminPasskeys = new Hono<{ Bindings: Bindings }>();

const getAdminUser = async (c: any): Promise<User | null> => {
	const session = await readSession(c);
	if (!session) return null;
	const user = await getUser(c.env.DB, session.user_id);
	if (!user || user.is_banned || user.role !== "admin") return null;
	return user;
};

type PasskeyRow = {
	id: string;
	user_id: string;
	name: string;
	credential_id: string;
	counter: number;
	created_at: number;
	last_used_at: number | null;
};

const formatDate = (ts: number | null, isZh: boolean): string => {
	if (!ts) return isZh ? "從未使用" : "Never";
	if (isZh) {
		return `${new Date(ts).toLocaleString("zh-TW", {
			timeZone: "Asia/Taipei",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
		})} (UTC+8)`;
	}
	return `${new Date(ts).toISOString().slice(0, 16).replace("T", " ")} UTC`;
};

export const renderPasskeysPage = (
	passkeys: PasskeyRow[],
	isZh: boolean = true,
): string => {
	const rows = passkeys.length === 0
		? `<tr><td colspan="5" class="muted empty-cell">${isZh ? "目前尚未在此帳號綁定任何 Passkey 裝置金鑰。點擊上方按鈕即可綁定。" : "No passkeys registered for this account yet. Click the button above to add one."}</td></tr>`
		: passkeys.map((p) => `
<tr>
  <td class="passkey-name">
    <span class="inline-icon-label">
      ${icon("key", 16)}
      ${escapeHtml(p.name)}
    </span>
  </td>
  <td><code class="mono-sm">${escapeHtml(p.credential_id.slice(0, 16))}…</code></td>
  <td class="muted">${formatDate(p.created_at, isZh)}</td>
  <td class="muted">${formatDate(p.last_used_at, isZh)}</td>
  <td class="actions">
    <button type="button"
            class="btn btn-danger js-delete-passkey"
            data-passkey-id="${escapeHtml(p.id)}"
            data-passkey-name="${escapeHtml(p.name)}">${isZh ? "刪除" : "Delete"}</button>
  </td>
</tr>`).join("");

	return `
<div class="card passkeys-card" data-lang="${isZh ? "zh-Hant" : "en"}">
  <div class="card-head card-head-wrap">
    <div>
      <h3>${isZh ? "Passkey 生物辨識與安全金鑰管理" : "Passkey &amp; Security Key Management"}</h3>
      <p class="muted card-desc">
        ${isZh
					? "在此綁定您的 Touch ID、Face ID 或 Windows Hello，未來在 <code>/admin/login</code> 即可免密碼登入。"
					: "Register Touch ID, Face ID, or Windows Hello to sign in passwordlessly at <code>/admin/login</code>."}
      </p>
    </div>
    <button id="btn-add-passkey" type="button" class="btn btn-primary">
      ${icon("key", 16)}
      ${isZh ? "綁定此裝置 Passkey (Touch ID / Face ID)" : "Register Passkey on this device"}
    </button>
  </div>

  <div id="passkey-alert" class="alert-box" role="status" aria-live="polite" hidden></div>

  <table>
    <thead>
      <tr>
        <th>${isZh ? "裝置名稱" : "Device"}</th>
        <th>${isZh ? "金鑰 ID" : "Credential ID"}</th>
        <th>${isZh ? "建立時間" : "Created"}</th>
        <th>${isZh ? "最後使用" : "Last used"}</th>
        <th>${isZh ? "操作" : "Actions"}</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>
</div>

<script src="/admin/passkeys/app.js"></script>
`;
};

const PASSKEYS_JS = `(function () {
  var card = document.querySelector(".passkeys-card");
  var isZh = !card || card.getAttribute("data-lang") !== "en";
  var alertBox = document.getElementById("passkey-alert");
  function showMsg(msg, isError) {
    if (!alertBox) return;
    alertBox.hidden = false;
    alertBox.textContent = msg;
    alertBox.className = "alert-box " + (isError ? "alert-bad" : "alert-ok");
  }

  function b64ToBytes(b64url) {
    var b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
    var pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
    var bin = atob(b64 + pad);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function bytesToB64(bytes) {
    var bin = "";
    for (var i = 0; i < bytes.byteLength; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "");
  }

  var btnAdd = document.getElementById("btn-add-passkey");
  if (btnAdd) {
    if (!window.PublicKeyCredential) {
      btnAdd.disabled = true;
      btnAdd.title = isZh ? "此瀏覽器不支援 WebAuthn / Passkey" : "WebAuthn / Passkey is not supported in this browser";
    } else {
      btnAdd.addEventListener("click", async function () {
        var defaultName = (isZh ? "我的 Passkey (" : "My Passkey (") + (navigator.platform || (isZh ? "裝置" : "Device")) + ")";
        var name = prompt(isZh ? "請為此裝置的 Passkey 命名（例如：MacBook Touch ID）：" : "Name this passkey (e.g. MacBook Touch ID):", defaultName);
        if (!name || !name.trim()) return;

        btnAdd.disabled = true;
        try {
          var chRes = await fetch("/admin/api/passkeys/register-challenge", {
            method: "POST",
            headers: { "content-type": "application/json" }
          });
          var chData = await chRes.json();
          if (!chRes.ok || !chData.challenge) {
            throw new Error(chData.error || (isZh ? "無法取得註冊挑戰" : "Failed to fetch registration challenge"));
          }

          var cred = await navigator.credentials.create({
            publicKey: {
              challenge: b64ToBytes(chData.challenge),
              rp: { name: "888echo Admin", id: window.location.hostname },
              user: {
                id: new TextEncoder().encode(chData.userId),
                name: chData.userName || "Admin",
                displayName: chData.userName || "Admin"
              },
              pubKeyCredParams: [
                { alg: -7, type: "public-key" } // ES256 (ECDSA P-256)
              ],
              authenticatorSelection: {
                authenticatorAttachment: "platform",
                userVerification: "preferred",
                residentKey: "preferred"
              },
              timeout: 60000
            }
          });

          if (!cred) throw new Error(isZh ? "使用者取消或認證失敗" : "Registration canceled");

          var credentialId = bytesToB64(new Uint8Array(cred.rawId));
          var clientDataJSON = bytesToB64(new Uint8Array(cred.response.clientDataJSON));
          var publicKeySpki = "";
          if (cred.response.getPublicKey) {
            var spki = cred.response.getPublicKey();
            if (spki) publicKeySpki = bytesToB64(new Uint8Array(spki));
          }
          if (!publicKeySpki) {
            throw new Error(isZh ? "瀏覽器未回傳 Passkey 公鑰 (getPublicKey)，請使用較新版本的瀏覽器。" : "Browser did not expose the Passkey public key (getPublicKey).");
          }

          var regRes = await fetch("/admin/api/passkeys/register", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              name: name.trim(),
              credentialId: credentialId,
              publicKeySpki: publicKeySpki,
              clientDataJSON: clientDataJSON,
              challenge: chData.challenge
            })
          });
          var regData = await regRes.json();
          if (regRes.ok && regData.ok) {
            showMsg(isZh ? "Passkey 綁定成功，頁面即將重新載入。" : "Passkey registered. Reloading...", false);
            setTimeout(function () { location.reload(); }, 800);
          } else {
            throw new Error(regData.error || (isZh ? "註冊失敗" : "Registration failed"));
          }
        } catch (err) {
          if (err.name === "NotAllowedError") {
            showMsg(isZh ? "已取消生物辨識操作" : "Biometric prompt canceled", true);
          } else {
            showMsg((isZh ? "Passkey 綁定失敗：" : "Passkey registration failed: ") + err.message, true);
          }
        } finally {
          btnAdd.disabled = false;
        }
      });
    }
  }

  document.addEventListener("click", async function (ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest(".js-delete-passkey") : null;
    if (!btn) return;
    var id = btn.getAttribute("data-passkey-id") || "";
    var name = btn.getAttribute("data-passkey-name") || "";
    if (!id) return;
    var msg = isZh
      ? "確定要刪除「" + name + "」這組 Passkey 嗎？刪除後將無法再以此金鑰登入。"
      : "Delete passkey \\"" + name + "\\"? You will no longer be able to sign in with it.";
    if (!confirm(msg)) return;
    btn.disabled = true;
    try {
      var res = await fetch("/admin/api/passkeys/" + encodeURIComponent(id), {
        method: "DELETE",
        headers: { "content-type": "application/json" }
      });
      var data = await res.json();
      if (res.ok && data.ok) {
        showMsg(isZh ? "Passkey 已成功刪除" : "Passkey deleted", false);
        setTimeout(function () { location.reload(); }, 500);
      } else {
        throw new Error(data.error || (isZh ? "刪除失敗" : "Delete failed"));
      }
    } catch (err) {
      btn.disabled = false;
      showMsg(err.message, true);
    }
  });
})();
`;

adminPasskeys.get("/passkeys/app.js", (c) =>
	c.body(PASSKEYS_JS, 200, { "content-type": "text/javascript; charset=utf-8" }),
);

// ----------------------------- Backend APIs -----------------------------

/**
 * Register challenge for admin user
 */
adminPasskeys.post("/api/passkeys/register-challenge", async (c) => {
	const user = await getAdminUser(c);
	if (!user) {
		return c.json({ error: "not_authorized" }, 403);
	}

	const challenge = generateChallenge();
	const key = `passkey_reg_chal:${challenge}`;
	await c.env.RATE_LIMITS.put(key, user.id, { expirationTtl: 120 });

	return c.json({
		challenge,
		rpId: new URL(c.req.url).hostname,
		userId: user.id,
		userName: user.name || "Admin",
	});
});

/**
 * Complete passkey registration
 */
adminPasskeys.post("/api/passkeys/register", async (c) => {
	const user = await getAdminUser(c);
	if (!user) {
		return c.json({ error: "not_authorized" }, 403);
	}

	const body = await c.req.json<{
		name?: string;
		credentialId?: string;
		publicKeySpki?: string;
		clientDataJSON?: string;
		challenge?: string;
	}>().catch(() => null);

	if (
		!body?.name?.trim() ||
		!body?.credentialId ||
		!body?.publicKeySpki ||
		!body?.clientDataJSON ||
		!body?.challenge
	) {
		return c.json({ error: "missing_registration_params" }, 400);
	}

	// Verify challenge
	const key = `passkey_reg_chal:${body.challenge}`;
	const storedUserId = await c.env.RATE_LIMITS.get(key);
	if (!storedUserId || storedUserId !== user.id) {
		return c.json({ error: "invalid_or_expired_challenge" }, 400);
	}
	await c.env.RATE_LIMITS.delete(key);

	const reqUrl = new URL(c.req.url);
	const regCheck = await verifyPasskeyRegistration({
		publicKeySpkiBase64: body.publicKeySpki,
		clientDataJsonBase64: body.clientDataJSON,
		expectedChallenge: body.challenge,
		expectedOrigin: `${reqUrl.protocol}//${reqUrl.host}`,
	});
	if (!regCheck.ok) {
		return c.json({ error: "invalid_registration_data" }, 400);
	}

	// Insert into admin_passkeys
	const id = ulid();
	const now = Date.now();
	await c.env.DB.prepare(
		`INSERT INTO admin_passkeys (id, user_id, name, credential_id, public_key, counter, created_at, last_used_at)
		 VALUES (?, ?, ?, ?, ?, 0, ?, NULL)`,
	)
		.bind(id, user.id, body.name.trim(), body.credentialId, body.publicKeySpki ?? "", now)
		.run();

	await adminInsertAudit(c.env.DB, {
		admin_id: user.id,
		action: "passkey.create",
		target_kind: "passkey",
		target_id: id,
		meta: { name: body.name },
	});

	return c.json({ ok: true, id });
});

/**
 * Delete a passkey
 */
adminPasskeys.delete("/api/passkeys/:id", async (c) => {
	const user = await getAdminUser(c);
	if (!user) {
		return c.json({ error: "not_authorized" }, 403);
	}

	const id = c.req.param("id");
	const result = await c.env.DB.prepare(
		`DELETE FROM admin_passkeys WHERE id = ? AND user_id = ?`,
	)
		.bind(id, user.id)
		.run();

	if (result.meta.changes > 0) {
		await adminInsertAudit(c.env.DB, {
			admin_id: user.id,
			action: "passkey.delete",
			target_kind: "passkey",
			target_id: id,
			meta: { id },
		});
	}

	return c.json({ ok: true });
});
