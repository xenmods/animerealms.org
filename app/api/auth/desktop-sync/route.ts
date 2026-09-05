import { NextRequest, NextResponse } from "next/server";
import { getDesktopSession, setDesktopSession } from "@/lib/desktop-auth-sync";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const token =
      req.cookies.get("authjs.session-token")?.value ||
      req.cookies.get("__Secure-authjs.session-token")?.value ||
      req.cookies.get("next-auth.session-token")?.value ||
      body.token;

    const cookies = req.cookies.getAll();

    setDesktopSession({
      token: token,
      cookies: cookies.map((c) => ({ name: c.name, value: c.value })),
      user: body.user,
    });

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message },
      { status: 500 }
    );
  }
}

export async function GET() {
  const session = getDesktopSession();

  if (session && (session.token || session.user)) {
    return NextResponse.json({
      authenticated: true,
      user: session.user,
      token: session.token,
      hasToken: Boolean(session.token),
    });
  }

  return NextResponse.json({
    authenticated: false,
  });
}