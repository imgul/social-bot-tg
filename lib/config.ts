/** Environment configuration (Next.js inlines NEXT_PUBLIC_*; server reads process.env at runtime). */

export const config = {
  secretKey: process.env.SECRET_KEY || "dev-secret-change-me",
  adminPassword: process.env.ADMIN_PASSWORD || "admin",
  telegramBotToken: (process.env.TELEGRAM_BOT_TOKEN || "").trim(),
  llmBaseUrl: (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, ""),
  llmApiKey: (process.env.LLM_API_KEY || "").trim(),
  llmModel: (process.env.LLM_MODEL || "gpt-4o-mini").trim(),
  get llmAvailable() {
    return !!this.llmApiKey;
  },
};
