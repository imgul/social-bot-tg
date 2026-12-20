import { test } from "node:test";
import assert from "node:assert/strict";
import { detectLanguage } from "../lib/lang";
import { runFilter } from "../lib/pipeline/filter";
import { runCategorize } from "../lib/pipeline/categorize";
import { runTranslate } from "../lib/pipeline/translate";
import { runRewrite } from "../lib/pipeline/rewrite";
import { runGenerate } from "../lib/pipeline/generate";

// ------------------------------------------------------------ language

test("detect english", () => {
  assert.equal(detectLanguage("This is a normal English sentence about AI models."), "en");
});

test("detect persian", () => {
  const fa = "اسپاتیفای پخش فایل‌های صوتی شخصی را در چند دستگاه ممکن میکند و کاربران می‌توانند استفاده کنند";
  assert.equal(detectLanguage(fa), "fa");
});

test("detect chinese", () => {
  assert.equal(detectLanguage("人工智能将修复问题，模型过于迎合用户"), "zh");
});

test("detect russian", () => {
  assert.equal(detectLanguage("Это тестовый текст на русском языке про технологии"), "ru");
});

test("detect empty", () => {
  assert.equal(detectLanguage(""), "en");
});

// ------------------------------------------------------------ filter

test("filter keeps tech content", async () => {
  const v = await runFilter(
    "New GitHub repo: fastapi-boilerplate. Production-ready template with auth and Docker. 2.4k stars.",
    "GitHub trending repos"
  );
  assert.equal(v.keep, true);
  assert.equal(v.promo, false);
});

test("filter drops promo", async () => {
  const v = await runFilter(
    "🔥 LIMITED TIME OFFER! Get 80% OFF, use code SECRET80, link in bio, buy now!",
    "AI news"
  );
  assert.equal(v.keep, false);
  assert.equal(v.promo, true);
});

test("filter drops crypto giveaway", async () => {
  const v = await runFilter(
    "🚀 GIVEAWAY ALERT 🚀 Retweet + follow to win 5 ETH! Airdrop whitelist open NOW — DM for details",
    "AI news"
  );
  assert.equal(v.keep, false);
});

test("filter drops persian promo", async () => {
  const v = await runFilter(
    "کد تخفیف ویژه فقط امروز! خرید با قیمت ویژه و ارسال رایگان، سفارش دهید",
    "Tech news"
  );
  assert.equal(v.keep, false);
});

// ------------------------------------------------------------ categorize

test("categorize ai", async () => {
  const r = await runCategorize("OpenAI releases new GPT-5 model with improved agent capabilities", [
    "AI / LLM", "Open Source & GitHub", "Programming & Dev", "Startups & VC",
    "Science & Research", "Tech Industry News", "Productivity & Tools", "Other",
  ]);
  assert.equal(r.category, "AI / LLM");
});

test("categorize github", async () => {
  const r = await runCategorize(
    "Check out this github repo with 5k stars, open source MIT license release",
    ["AI / LLM", "Open Source & GitHub", "Programming & Dev", "Startups & VC", "Other"]
  );
  assert.equal(r.category, "Open Source & GitHub");
});

test("categorize startup", async () => {
  const r = await runCategorize(
    "Startup raises $40M Series A funding round led by top VC investors",
    ["AI / LLM", "Open Source & GitHub", "Startups & VC", "Other"]
  );
  assert.equal(r.category, "Startups & VC");
});

// ------------------------------------------------------------ translate

test("translate skips same language", async () => {
  const r = await runTranslate("Hello world, this is English.", "en");
  assert.equal(r.translated, false);
  assert.equal(r.engine, "skip");
});

test("translate detects source", async () => {
  const fa = "اسپاتیفای پخش فایل‌های صوتی شخصی را در چند دستگاه ممکن میکند و کاربران می‌توانند استفاده کنند";
  const r = await runTranslate(fa, "en");
  assert.equal(r.source, "fa");
  assert.equal(r.target, "en");
});

// ------------------------------------------------------------ rewrite

test("rewrite extracts title", async () => {
  const text =
    "Apple rumored to build Mac Neo\n\nApple is reportedly working on a budget desktop called Mac Neo, priced around $300.";
  const r = await runRewrite(text);
  assert.equal(r.title, "Apple rumored to build Mac Neo");
  assert.ok(r.summary.length > 0);
  assert.ok(r.body.length > 0);
});

// ------------------------------------------------------------ generate

test("generate all platforms", async () => {
  const r = await runGenerate(
    "FastAPI boilerplate hits 10k stars",
    "A popular FastAPI template reached 10k GitHub stars this week.",
    "The project provides auth, tests and Docker out of the box.\n\nIt supports PostgreSQL and Redis.",
    { tags: ["python", "fastapi"], url: "https://github.com/example/repo" }
  );
  assert.ok(String(r.blog.content_md).startsWith("#"));
  assert.ok(Array.isArray(r.x) && r.x.length > 0);
  for (const t of r.x as string[]) assert.ok(t.length <= 280, `tweet too long: ${t.length}`);
  for (const p of ["linkedin", "whatsapp", "instagram", "facebook"]) {
    assert.ok(typeof r[p] === "string" && r[p].length > 0, `missing ${p}`);
  }
  assert.ok(String(r.instagram).includes("#python"));
});

test("generate respects platform selection", async () => {
  const r = await runGenerate("T", "S", "B", { platforms: ["x", "whatsapp"] });
  assert.ok("x" in r && "whatsapp" in r);
  assert.ok(!("linkedin" in r));
  assert.ok(!("facebook" in r));
});

// ---------------------------------------------------------------- extractPost
import { extractPost } from "../lib/telegram";

test("extractPost maps a DM channel-forward to its origin", () => {
  const p = extractPost({
    message: {
      message_id: 7,
      chat: { id: 999888777, type: "private" },
      text: "Hello world",
      forward_origin: {
        type: "channel",
        chat: { id: -1001234567890, title: "AI News", username: "ai_news" },
        message_id: 42,
      },
    },
  });
  assert.ok(p);
  assert.equal(p!.chat_id, "-1001234567890");
  assert.equal(p!.message_id, 42);
  assert.equal(p!.chat_title, "AI News");
  assert.equal(p!.url, "https://t.me/ai_news/42");
});

test("extractPost supports legacy forward_from_chat fields", () => {
  const p = extractPost({
    message: {
      message_id: 9,
      chat: { id: 111, type: "private" },
      text: "x",
      forward_from_chat: { id: -100999, title: "Legacy" },
      forward_from_message_id: 5,
    },
  });
  assert.ok(p);
  assert.equal(p!.chat_id, "-100999");
  assert.equal(p!.message_id, 5);
  assert.equal(p!.url, "https://t.me/c/999/5"); // private channel fallback link
});

test("extractPost ignores plain DMs and non-channel forwards", () => {
  assert.equal(extractPost({ message: { message_id: 1, chat: { id: 1, type: "private" }, text: "hi" } }), null);
  assert.equal(
    extractPost({
      message: {
        message_id: 2,
        chat: { id: 1, type: "private" },
        text: "hi",
        forward_origin: { type: "user", sender_user: { id: 5 } },
      },
    }),
    null
  );
});

test("extractPost still handles native channel_post", () => {
  const p = extractPost({
    channel_post: {
      message_id: 77,
      chat: { id: -100555, title: "Native", username: "native" },
      text: "post",
    },
  });
  assert.ok(p);
  assert.equal(p!.chat_id, "-100555");
  assert.equal(p!.message_id, 77);
});

// ---------------------------------------------------------------- webhookSecret
import { webhookSecret } from "../lib/tg";

test("webhookSecret only accepts Telegram-safe secret formats", () => {
  const orig = process.env.TELEGRAM_WEBHOOK_SECRET;
  try {
    process.env.TELEGRAM_WEBHOOK_SECRET = "abc-XYZ_123";
    assert.equal(webhookSecret(), "abc-XYZ_123");
    process.env.TELEGRAM_WEBHOOK_SECRET = "has spaces!";
    assert.equal(webhookSecret(), null); // would make setWebhook 400
    process.env.TELEGRAM_WEBHOOK_SECRET = "";
    assert.equal(webhookSecret(), null);
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    assert.equal(webhookSecret(), null);
  } finally {
    if (orig !== undefined) process.env.TELEGRAM_WEBHOOK_SECRET = orig;
    else delete process.env.TELEGRAM_WEBHOOK_SECRET;
  }
});

// ---------------------------------------------------------------- resolveLlmConfig
import { resolveLlmConfig } from "../lib/llm";

test("resolveLlmConfig: no key anywhere means heuristic mode", () => {
  // assumes LLM_API_KEY is unset in the test environment (heuristic CI)
  if (process.env.LLM_API_KEY) return;
  assert.equal(resolveLlmConfig(null), null);
  assert.equal(resolveLlmConfig({}), null);
  assert.equal(resolveLlmConfig({ model: "only-a-model" }), null);
});

test("resolveLlmConfig: settings overlay and normalize", () => {
  if (process.env.LLM_API_KEY) return;
  const cfg = resolveLlmConfig({
    api_key: "sk-test",
    base_url: "https://example.com/v1/",
    model: "my-model",
    temperature: 0.7,
  });
  assert.ok(cfg);
  assert.equal(cfg!.apiKey, "sk-test");
  assert.equal(cfg!.baseUrl, "https://example.com/v1"); // trailing slash trimmed
  assert.equal(cfg!.model, "my-model");
  assert.equal(cfg!.temperature, 0.7);
});

test("resolveLlmConfig: invalid temperature falls back to default", () => {
  if (process.env.LLM_API_KEY) return;
  const cfg = resolveLlmConfig({ api_key: "k", temperature: 9 });
  assert.ok(cfg);
  assert.equal(cfg!.temperature, 0.4);
});

// ---------------------------------------------------------------- automations plan
import { channelMatches, mergePlans, selectAutomations, type Automation } from "../lib/pipeline/plan";

const A = (over: Partial<Automation>): Automation => ({
  id: 1,
  enabled: true,
  priority: 0,
  channel_ids: [],
  category_ids: [],
  stages: ["filter"],
  platforms: [],
  ...over,
});

test("selectAutomations: wildcards, scopes, priority order", () => {
  const autos = [
    A({ id: 1, priority: 0, channel_ids: [7], category_ids: [3], stages: ["filter"] }),
    A({ id: 2, priority: 5, channel_ids: [], category_ids: [], stages: ["rewrite"] }),
    A({ id: 3, priority: 1, channel_ids: [7], category_ids: [], stages: ["translate"] }),
    A({ id: 4, priority: 9, enabled: false, channel_ids: [], stages: ["generate"] }),
  ];
  // channel 7, category 3 → wildcard (2), exact (1), channel-only (3); disabled excluded
  const m = selectAutomations(autos, 7, 3);
  assert.deepEqual(m.map((a) => a.id), [2, 3, 1]); // priority 5,1,0
  // wrong category → exact match drops, channel-only + wildcard stay
  const m2 = selectAutomations(autos, 7, 99);
  assert.deepEqual(m2.map((a) => a.id), [2, 3]);
  // unknown channel → only wildcard
  assert.deepEqual(selectAutomations(autos, 8, 3).map((a) => a.id), [2]);
  // category unknown (null) → category-filtered automation excluded
  assert.deepEqual(selectAutomations(autos, 7, null).map((a) => a.id), [2, 3]);
});

test("channelMatches: channel scope only, priority order", () => {
  const autos = [
    A({ id: 1, priority: 0, channel_ids: [7], category_ids: [3] }),
    A({ id: 2, priority: 5, channel_ids: [] }),
    A({ id: 3, priority: 2, channel_ids: [9] }),
  ];
  assert.deepEqual(channelMatches(autos, 7).map((a) => a.id), [2, 1]);
});

test("mergePlans: stage order + dedupe, platform union + wildcard, instructions", () => {
  const matched = [
    A({ id: 1, priority: 10, stages: ["rewrite", "generate"], platforms: ["blog"], instructions: "Be sharp." }),
    A({ id: 2, priority: 5, stages: ["filter", "categorize", "rewrite"], platforms: ["x", "blog"] }),
    A({ id: 3, priority: 1, stages: ["translate"], platforms: [], instructions: "Keep links." }),
  ];
  const m = mergePlans(matched, ["linkedin"]);
  assert.deepEqual(m.stages, ["rewrite", "generate", "filter", "categorize", "translate"]);
  // union of explicit platforms + defaults pulled in by the wildcard
  assert.deepEqual(m.platforms, ["blog", "x", "linkedin"]);
  assert.equal(m.instructions, "Be sharp.\n\nKeep links.");
  // invalid stage/platform keys are dropped
  const bad = mergePlans([A({ stages: ["nope", "filter"], platforms: ["tiktok", "x"] })], []);
  assert.deepEqual(bad.stages, ["filter"]);
  assert.deepEqual(bad.platforms, ["x"]);
});

test("mergePlans: per-node config, highest priority wins", () => {
  const matched = [
    A({ id: 1, priority: 10, stages: ["rewrite"], stage_config: { rewrite: { prompt: "Sharp tone." } } }),
    A({ id: 2, priority: 5, stages: ["rewrite", "translate"], stage_config: { rewrite: { prompt: "Low prio." }, translate: { target_language: "fa" } } }),
  ];
  const m = mergePlans(matched, []);
  assert.equal(m.config.rewrite?.prompt, "Sharp tone."); // priority 10 wins
  assert.equal(m.config.translate?.target_language, "fa");
});

test("automation validate sanitizes stage_config", async () => {
  const { validate } = await import("../lib/automations");
  const { value } = validate({
    name: "t",
    stages: ["filter"],
    platforms: [],
    stage_config: {
      filter: { prompt: "  skip ads  ", bogus: 1 },
      translate: { target_language: "  fa  " },
      generate: { prompt: "" },
      nope: { prompt: "x" },
    },
  });
  assert.deepEqual(value!.stage_config, {
    filter: { prompt: "skip ads" },
    translate: { target_language: "fa" },
  });
});
