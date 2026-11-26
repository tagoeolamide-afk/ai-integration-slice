import { z } from "zod";
import { checkConfig } from "./config-check";

/**
 * Secrets and machine-specific settings from .env.local, validated once. A missing key fails
 * loudly with the variable's name. Everything tunable (models, timeouts, limits…) lives in
 * tally.config.ts, which is checked here too, so both are validated at startup.
 */
const schema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),

  GEMINI_API_KEY: z.string().min(1, "GEMINI_API_KEY is required"),

  DEEPSEEK_API_KEY: z.string().min(1, "DEEPSEEK_API_KEY is required"),
  DEEPSEEK_BASE_URL: z.string().url().default("https://api.deepseek.com"),

  STORAGE_DIR: z.string().default("./storage"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  checkConfig();
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid server environment (check app/.env.local):\n${problems}`);
  }
  cached = parsed.data;
  return cached;
}
