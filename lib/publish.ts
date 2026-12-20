/** Social publishing adapters. Without credentials → dry-run (records intent). */

export interface PublishResult {
  ok: boolean;
  external_id?: string | null;
  error?: string | null;
  dry_run?: boolean;
  detail?: Record<string, any>;
}

async function postJson(url: string, body: any, headers: Record<string, string>): Promise<{ status: number; text: string; json(): any; headers: Headers }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  return {
    status: res.status,
    text,
    headers: res.headers,
    json: () => {
      try { return JSON.parse(text); } catch { return {}; }
    },
  };
}

async function publishX(text: string, cfg: Record<string, any>): Promise<PublishResult> {
  const token = cfg.access_token || process.env.X_ACCESS_TOKEN || "";
  if (!token) return { ok: true, dry_run: true, external_id: "dry-run", detail: { would_post: text.slice(0, 280) } };
  try {
    let tweetId: string | null = null;
    let firstId = "";
    const chunks = text.split("\n\n");
    for (let i = 0; i < chunks.length; i++) {
      const payload: any = { text: chunks[i].slice(0, 280) };
      if (tweetId) payload.reply = { in_reply_to_tweet_id: tweetId };
      const r = await postJson("https://api.twitter.com/2/tweets", payload, {
        Authorization: `Bearer ${token}`,
      });
      if (r.status >= 400) return { ok: false, error: `X API ${r.status}: ${r.text.slice(0, 300)}` };
      tweetId = r.json()?.data?.id ?? null;
      if (i === 0) firstId = tweetId || "";
    }
    return { ok: true, external_id: firstId };
  } catch (e: any) {
    return { ok: false, error: String(e?.message || e) };
  }
}

async function publishLinkedin(text: string, cfg: Record<string, any>): Promise<PublishResult> {
  const token = cfg.access_token || process.env.LINKEDIN_ACCESS_TOKEN || "";
  const author = cfg.author_urn || process.env.LINKEDIN_AUTHOR_URN || "";
  if (!token || !author) return { ok: true, dry_run: true, external_id: "dry-run", detail: { would_post: text.slice(0, 500) } };
  try {
    const r = await fetch("https://api.linkedin.com/rest/posts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "LinkedIn-Version": "202506",
        "X-Restli-Protocol-Version": "2.0.0",
      },
      body: JSON.stringify({
        author,
        commentary: text,
        visibility: "PUBLIC",
        distributionState: "DRAFT",
        lifecycleState: "PUBLISHED",
        isReshareDisabledByAuthor: false,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (r.status >= 400) return { ok: false, error: `LinkedIn ${r.status}: ${(await r.text()).slice(0, 300)}` };
    return { ok: true, external_id: r.headers.get("x-restli-id") || "ok" };
  } catch (e: any) {
    return { ok: false, error: String(e?.message || e) };
  }
}

async function publishInstagram(text: string, cfg: Record<string, any>): Promise<PublishResult> {
  const token = cfg.access_token || process.env.INSTAGRAM_ACCESS_TOKEN || "";
  const userId = cfg.user_id || process.env.INSTAGRAM_USER_ID || "";
  const imageUrl = cfg.image_url || process.env.INSTAGRAM_IMAGE_URL || "";
  if (!token || !userId) return { ok: true, dry_run: true, external_id: "dry-run", detail: { would_post: text.slice(0, 500) } };
  if (!imageUrl) return { ok: false, error: "Instagram requires an image URL (set config.image_url)" };
  try {
    const create = await fetch(
      `https://graph.facebook.com/v19.0/${userId}/media`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_url: imageUrl, caption: text.slice(0, 2200), access_token: token }),
        signal: AbortSignal.timeout(30_000),
      }
    );
    if (create.status >= 400) return { ok: false, error: `IG container ${create.status}: ${(await create.text()).slice(0, 300)}` };
    const container = (await create.json()).id;
    const publish = await fetch(
      `https://graph.facebook.com/v19.0/${userId}/media_publish`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ creation_id: container, access_token: token }),
        signal: AbortSignal.timeout(30_000),
      }
    );
    if (publish.status >= 400) return { ok: false, error: `IG publish ${publish.status}: ${(await publish.text()).slice(0, 300)}` };
    return { ok: true, external_id: (await publish.json()).id || "ok" };
  } catch (e: any) {
    return { ok: false, error: String(e?.message || e) };
  }
}

async function publishFacebook(text: string, cfg: Record<string, any>): Promise<PublishResult> {
  const token = cfg.page_access_token || process.env.FACEBOOK_PAGE_TOKEN || "";
  const pageId = cfg.page_id || process.env.FACEBOOK_PAGE_ID || "";
  if (!token || !pageId) return { ok: true, dry_run: true, external_id: "dry-run", detail: { would_post: text.slice(0, 500) } };
  try {
    const r = await fetch(`https://graph.facebook.com/v19.0/${pageId}/feed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, access_token: token }),
      signal: AbortSignal.timeout(30_000),
    });
    if (r.status >= 400) return { ok: false, error: `FB ${r.status}: ${(await r.text()).slice(0, 300)}` };
    return { ok: true, external_id: (await r.json()).id || "ok" };
  } catch (e: any) {
    return { ok: false, error: String(e?.message || e) };
  }
}

async function publishWhatsapp(text: string, cfg: Record<string, any>): Promise<PublishResult> {
  const webhook = cfg.webhook_url || process.env.WHATSAPP_WEBHOOK_URL || "";
  if (!webhook) return { ok: true, dry_run: true, external_id: "dry-run", detail: { would_post: text.slice(0, 500) } };
  try {
    const r = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform: "whatsapp", text }),
      signal: AbortSignal.timeout(30_000),
    });
    if (r.status >= 400) return { ok: false, error: `WA webhook ${r.status}: ${(await r.text()).slice(0, 300)}` };
    return { ok: true, external_id: "webhook" };
  } catch (e: any) {
    return { ok: false, error: String(e?.message || e) };
  }
}

async function publishTelegram(text: string, cfg: Record<string, any>): Promise<PublishResult> {
  const chatId = cfg.chat_id || process.env.TELEGRAM_TARGET_CHAT_ID || "";
  const token = cfg.bot_token || process.env.TELEGRAM_BOT_TOKEN || "";
  if (!chatId || !token) return { ok: true, dry_run: true, external_id: "dry-run", detail: { would_post: text.slice(0, 500) } };
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
      signal: AbortSignal.timeout(30_000),
    });
    const data = await r.json();
    if (!data.ok) return { ok: false, error: `TG ${data.error_code}: ${data.description}` };
    return { ok: true, external_id: String(data.result?.message_id) };
  } catch (e: any) {
    return { ok: false, error: String(e?.message || e) };
  }
}

const PUBLISHERS: Record<string, (text: string, cfg: Record<string, any>) => Promise<PublishResult>> = {
  x: publishX,
  linkedin: publishLinkedin,
  instagram: publishInstagram,
  facebook: publishFacebook,
  whatsapp: publishWhatsapp,
  telegram: publishTelegram,
};

export async function publish(platform: string, text: string, cfg?: Record<string, any> | null): Promise<PublishResult> {
  const fn = PUBLISHERS[platform];
  if (!fn) return { ok: false, error: `unknown platform: ${platform}` };
  try {
    return await fn(text, cfg || {});
  } catch (e: any) {
    console.error(`publish ${platform} failed`, e);
    return { ok: false, error: String(e?.message || e) };
  }
}
