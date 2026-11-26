import { NextResponse, type NextRequest } from "next/server";

/**
 * Fast first gate: no session cookie → straight to sign-in, before any page renders.
 * The real check (cookie matches an unexpired session) happens server-side in requireUser().
 */
export function middleware(req: NextRequest) {
  if (!req.cookies.has("tally_session")) {
    return NextResponse.redirect(new URL("/sign-in", req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/upload/:path*", "/batches/:path*"],
};
