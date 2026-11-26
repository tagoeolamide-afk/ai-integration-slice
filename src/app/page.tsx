import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/session";

// No landing page (per brief): signed-in users go to upload, everyone else to sign-in.
export default async function Home() {
  redirect((await getCurrentUser()) ? "/upload" : "/sign-in");
}
