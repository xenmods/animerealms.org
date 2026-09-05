import { NextResponse } from "next/server";

export async function GET() {
  const clientId = process.env.ANILIST_ID || "21642";
  const redirectUri = "http://localhost:3000/api/auth/callback/anilist";
  const anilistAuthUrl = `https://anilist.co/api/v2/oauth/authorize?client_id=${clientId}&response_type=code&redirect_uri=${encodeURIComponent(
    redirectUri
  )}`;
  const response = NextResponse.redirect(anilistAuthUrl);
  response.cookies.set("authjs.callback-url", "http://localhost:3000/en/auth/success", { path: "/" });
  response.cookies.set("next-auth.callback-url", "http://localhost:3000/en/auth/success", { path: "/" });
  return response;
}
