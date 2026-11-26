/**
 * Prisma is used only to browse the database (`npm run db:studio`). The app itself talks to
 * Postgres with `pg`, and the schema is owned by db/migrations — run `npm run db:pull` after a
 * migration to refresh prisma/schema.prisma. Never run `prisma migrate` or `prisma db push` here.
 */
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd(), true);

export default {
  schema: "prisma/schema.prisma",
  datasource: { url: process.env.DATABASE_URL },
};
