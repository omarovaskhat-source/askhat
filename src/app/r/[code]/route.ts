import { NextResponse, type NextRequest } from "next/server";

// Partner / developer referral link: /r/<code> remembers the code for 30 days,
// then sends the visitor to customer sign-up. The code is attached after onboarding.
export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const clean = code.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);
  const res = NextResponse.redirect(new URL("/ru/login?mode=signup&role=customer", request.url));
  if (clean.length >= 3) {
    res.cookies.set("senim_ref", clean, { maxAge: 60 * 60 * 24 * 30, path: "/", sameSite: "lax", httpOnly: true });
  }
  return res;
}
