/**
 * Admin Passkey Management: register, list, and delete FIDO2 / WebAuthn Passkeys.
 */

import { escapeHtml } from "../../admin-ui/escape";
import { adminInsertAudit } from "../../db/queries";
import { generateChallenge, importPasskeySpki } from "../../lib/passkey";
import { ulid } from "../../lib/ulid";
import { peekCachedLatestVersion } from "../../lib/version-check";
import { adminRouter, renderPage, requireAdmin } from "./middleware";

export const passkeysRoutes = adminRouter();

const PASSKEY_REG_CHALLENGE_PREFIX = "passkey_reg_chal:";
const REG_CHALLENGE_TTL_SECONDS = 120;

type PasskeyRow = {
	id: string;
	user_id: string;
	name: string;
	credential_id: string;
	counter: number;
	created_at: number;
	last_used_at: number | null;
};

const formatDate = (ts: number | null): string => {
	if (!ts) return "Never used";
	return `${new Date(ts).toISOString().replace("T", " ").slice(0, 16)} UTC`;
};

export const renderPasskeysPage = (passkeys: PasskeyRow[]): string => {
	const rows =
		passkeys.length === 0
			? `<tr><td colspan="5" style="text-align:center;padding:2rem;" class="muted">尚未綁定任何 Passkey。點擊右上角「綁定此裝置 Passkey」即可新增 Touch ID / Face ID / 安全金鑰。</td></tr>`
			: passkeys
					.map(
						(p) => `
<tr>
  <td style="font-weight:600;">${escapeHtml(p.name)}</td>
  <td><code style="font-size:0.8rem;">${escapeHtml(p.credential_id.slice(0, 16))}…</code></td>
  <td class="muted">${formatDate(p.created_at)}</td>
  <td class="muted">${formatDate(p.last_used_at)}</td>
  <td>
    <button type="button" class="btn btn-delete-passkey" style="color:var(--bad);padding:0.3rem 0.6rem;font-size:0.8rem;" data-delete-id="${escapeHtml(p.id)}" data-delete-name="${escapeHtml(p.name)}">刪除</button>
  </td>
</tr>`,
					)
					.join("");

	return `
<div class="card" style="margin-bottom:1.5rem;">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap;margin-bottom:1rem;">
    <div>
      <h3 style="margin:0 0 0.35rem 0;">Passkey 生物辨識與安全金鑰管理</h3>
      <p class="muted" style="margin:0;font-size:0.875rem;">
        綁定此裝置的 Touch ID、Face ID、Windows Hello 或密碼管理員金鑰後，未來即可從 <a href="/admin/login"><code>/admin/login</code></a> 直接免密碼登入。
      </p>
    </div>
    <button id="btn-add-passkey" type="button" class="btn btn-primary" style="display:inline-flex;align-items:center;gap:0.4rem;padding:0.6rem 1rem;">
      + 綁定此裝置 Passkey
    </button>
  </div>

  <div id="passkey-alert" style="display:none;padding:0.75rem 1rem;border-radius:6px;margin-bottom:1rem;font-size:0.875rem;"></div>

  <table id="passkeys-table">
    <thead>
      <tr>
        <th>裝置名稱</th>
        <th>金鑰 ID</th>
        <th>建立時間</th>
        <th>最後使用</th>
        <th>操作</th>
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
  var alertBox = document.getElementById("passkey-alert");
  function showMsg(msg, isError) {
    if (!alertBox) return;
    alertBox.style.display = "block";
    alertBox.textContent = msg;
    alertBox.style.background = isError ? "rgba(239, 68, 68, 0.12)" : "rgba(16, 185, 129, 0.12)";
    alertBox.style.color = isError ? "#ef4444" : "#10b981";
    alertBox.style.border = isError ? "1px solid rgba(239, 68, 68, 0.3)" : "1px solid rgba(16, 185, 129, 0.3)";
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
      btnAdd.title = "此瀏覽器不支援 WebAuthn / Passkey";
    } else {
      btnAdd.addEventListener("click", async function () {
        var name = prompt("請為此裝置的 Passkey 命名（例如：MacBook Touch ID）：", "我的 Passkey");
        if (!name || !name.trim()) return;

        btnAdd.disabled = true;
        try {
          var chRes = await fetch("/admin/api/passkeys/register-challenge", {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json" }
          });
          var chData = await chRes.json();
          if (!chRes.ok || !chData.challenge) {
            throw new Error(chData.error || "無法取得註冊挑戰");
          }

          var cred = await navigator.credentials.create({
            publicKey: {
              challenge: b64ToBytes(chData.challenge),
              rp: { name: "Garrul Admin", id: window.location.hostname },
              user: {
                id: new TextEncoder().encode(chData.userId),
                name: chData.userName || "Admin",
                displayName: chData.userName || "Admin"
              },
              pubKeyCredParams: [
                { alg: -7, type: "public-key" },
                { alg: -257, type: "public-key" }
              ],
              authenticatorSelection: {
                userVerification: "preferred",
                residentKey: "preferred"
              },
              timeout: 60000
            }
          });

          if (!cred) throw new Error("使用者取消或認證失敗");

          var credentialId = bytesToB64(new Uint8Array(cred.rawId));
          var publicKeySpki = "";
          if (cred.response && typeof cred.response.getPublicKey === "function") {
            var spki = cred.response.getPublicKey();
            if (spki) publicKeySpki = bytesToB64(new Uint8Array(spki));
          }
          if (!publicKeySpki) {
            throw new Error("瀏覽器未提供 SPKI 公鑰（請使用新版 Chrome / Safari / Edge / Firefox）");
          }

          var regRes = await fetch("/admin/api/passkeys/register", {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              name: name.trim(),
              credentialId: credentialId,
              publicKeySpki: publicKeySpki,
              challenge: chData.challenge
            })
          });
          var regData = await regRes.json();
          if (regRes.ok && regData.ok) {
            showMsg("Passkey 綁定成功！頁面即將重新載入...", false);
            setTimeout(function () { location.reload(); }, 600);
          } else {
            throw new Error(regData.error || "註冊失敗");
          }
        } catch (err) {
          if (err && err.name === "NotAllowedError") {
            showMsg("已取消生物辨識操作", true);
          } else {
            showMsg("Passkey 綁定失敗：" + (err && err.message ? err.message : String(err)), true);
          }
        } finally {
          btnAdd.disabled = false;
        }
      });
    }
  }

  var table = document.getElementById("passkeys-table");
  if (table) {
    table.addEventListener("click", async function (e) {
      var btn = e.target && e.target.closest ? e.target.closest(".btn-delete-passkey") : null;
      if (!btn) return;
      var id = btn.getAttribute("data-delete-id");
      var name = btn.getAttribute("data-delete-name") || "";
      if (!id) return;
      if (!confirm("確定要刪除「" + name + "」這組 Passkey 嗎？刪除後將無法再以此金鑰登入。")) return;
      try {
        var res = await fetch("/admin/api/passkeys/" + encodeURIComponent(id), {
          method: "DELETE",
          credentials: "same-origin",
          headers: { "content-type": "application/json" }
        });
        var data = await res.json();
        if (res.ok && data.ok) {
          showMsg("Passkey 已刪除", false);
          setTimeout(function () { location.reload(); }, 400);
        } else {
          throw new Error(data.error || "刪除失敗");
        }
      } catch (err) {
        showMsg(err && err.message ? err.message : String(err), true);
      }
    });
  }
})();
`;

passkeysRoutes.get("/passkeys", async (c) => {
	const user = await requireAdmin(c);
	if (user instanceof Response) return user;
	const [updateInfo, rows] = await Promise.all([
		peekCachedLatestVersion(c.env),
		c.env.DB.prepare(
			`SELECT id, user_id, name, credential_id, counter, created_at, last_used_at
			   FROM admin_passkeys
			  WHERE user_id = ?
			  ORDER BY created_at DESC`,
		)
			.bind(user.id)
			.all<PasskeyRow>(),
	]);
	return c.html(
		renderPage(c, "Passkeys", renderPasskeysPage(rows.results ?? []), user, updateInfo),
	);
});

passkeysRoutes.get("/passkeys/app.js", (c) =>
	c.body(PASSKEYS_JS, 200, { "content-type": "text/javascript; charset=utf-8" }),
);

passkeysRoutes.post("/api/passkeys/register-challenge", async (c) => {
	const user = await requireAdmin(c);
	if (user instanceof Response) return user;

	const challenge = generateChallenge();
	await c.env.OAUTH_STATE.put(`${PASSKEY_REG_CHALLENGE_PREFIX}${challenge}`, user.id, {
		expirationTtl: REG_CHALLENGE_TTL_SECONDS,
	});

	return c.json({
		challenge,
		rpId: new URL(c.req.url).hostname,
		userId: user.id,
		userName: user.email || user.name || "Admin",
	});
});

passkeysRoutes.post("/api/passkeys/register", async (c) => {
	const user = await requireAdmin(c);
	if (user instanceof Response) return user;

	const body = await c.req
		.json<{
			name?: string;
			credentialId?: string;
			publicKeySpki?: string;
			challenge?: string;
		}>()
		.catch(() => null);

	if (!body?.name?.trim() || !body?.credentialId || !body?.publicKeySpki || !body?.challenge) {
		return c.json({ error: "缺少註冊參數" }, 400);
	}

	const key = `${PASSKEY_REG_CHALLENGE_PREFIX}${body.challenge}`;
	const storedUserId = await c.env.OAUTH_STATE.get(key);
	if (!storedUserId || storedUserId !== user.id) {
		return c.json({ error: "挑戰已過期或無效，請重試" }, 400);
	}
	await c.env.OAUTH_STATE.delete(key);

	try {
		await importPasskeySpki(body.publicKeySpki);
	} catch {
		return c.json({ error: "不支援的 Passkey 公鑰格式" }, 400);
	}

	const id = ulid();
	const now = Date.now();
	const trimmedName = body.name.trim().slice(0, 80);
	try {
		await c.env.DB.prepare(
			`INSERT INTO admin_passkeys (id, user_id, name, credential_id, public_key, counter, created_at, last_used_at)
			 VALUES (?, ?, ?, ?, ?, 0, ?, NULL)`,
		)
			.bind(id, user.id, trimmedName, body.credentialId, body.publicKeySpki, now)
			.run();
	} catch {
		return c.json({ error: "此 Passkey 已註冊過" }, 409);
	}

	await adminInsertAudit(c.env.DB, {
		admin_id: user.id,
		action: "passkey.create",
		target_kind: "system",
		target_id: id,
		meta: { name: trimmedName },
	});

	return c.json({ ok: true, id });
});

passkeysRoutes.delete("/api/passkeys/:id", async (c) => {
	const user = await requireAdmin(c);
	if (user instanceof Response) return user;

	const id = c.req.param("id");
	await c.env.DB.prepare(`DELETE FROM admin_passkeys WHERE id = ? AND user_id = ?`)
		.bind(id, user.id)
		.run();

	await adminInsertAudit(c.env.DB, {
		admin_id: user.id,
		action: "passkey.delete",
		target_kind: "system",
		target_id: id,
		meta: { id },
	});

	return c.json({ ok: true });
});
