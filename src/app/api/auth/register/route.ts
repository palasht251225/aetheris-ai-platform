import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth";
import { createUserAccount } from "@/lib/store";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { name, email, password } = body;

    if (!name?.trim() || !email?.includes("@") || !password || password.length < 6) {
      return NextResponse.json(
        { error: "Provide a valid name, email, and password (min 6 characters)." },
        { status: 400 }
      );
    }

    const user = createUserAccount({ name, email, password });
    const token = signSessionToken({
      userId: user.id,
      email: user.email,
      name: user.name,
      plan: user.plan,
      role: user.role,
    });

    const res = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        plan: user.plan,
        creditsBalance: user.creditsBalance,
      },
    });

    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Registration failed" }, { status: 409 });
  }
}
