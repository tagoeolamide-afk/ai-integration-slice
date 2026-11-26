/**
 * Loads .env.local then .env for scripts that run outside Next.js (migrate, worker).
 * Uses Next's own loader so values resolve exactly as they do in the app.
 */
import { loadEnvConfig } from "@next/env";

export function loadEnv() {
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
}
