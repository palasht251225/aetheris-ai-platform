import { NextRequest, NextResponse } from "next/server";
import { analyzeImageWithAI } from "@/lib/gemini";
import { assertSafeRemoteUrl } from "@/lib/security";
import { checkRateLimit, getClientIp, rateLimitHeaders } from "@/lib/rate-limit";
import { getServerSession } from "@/lib/auth";
import { recordTelemetry } from "@/lib/telemetry";

export async function POST(req: NextRequest) {
  const start = Date.now();
  const requestId = req.headers.get("x-request-id") || crypto.randomUUID();
  const session = getServerSession();
  const rl = await checkRateLimit({
    key: `vision:${session.isGuest ? getClientIp(req) : session.userId}`,
    plan: session.plan,
  });

  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait before retrying." },
      { status: 429, headers: rateLimitHeaders(rl) }
    );
  }

  try {
    const body = await req.json();
    const { imageUrl, prompt, customApiKey } = body;

    if (!imageUrl) {
      return NextResponse.json(
        { error: "Image URL is required" },
        { status: 400, headers: rateLimitHeaders(rl) }
      );
    }

    // SSRF protection before server fetches remote image bytes
    try {
      assertSafeRemoteUrl(imageUrl);
    } catch (ssrfErr: any) {
      return NextResponse.json(
        { error: ssrfErr.message },
        { status: 400, headers: rateLimitHeaders(rl) }
      );
    }

    const result = await analyzeImageWithAI({
      imageUrl,
      prompt,
      customApiKey,
    });

    recordTelemetry({
      requestId,
      route: "/api/vision",
      method: "POST",
      status: 200,
      durationMs: Date.now() - start,
      userId: session.userId,
      simulated: result.simulated,
    });

    return NextResponse.json(
      {
        success: true,
        analysis: result,
        creditsCost: 3,
      },
      { headers: { ...rateLimitHeaders(rl), "X-Request-Id": requestId } }
    );
  } catch (error: any) {
    console.error("API /api/vision error:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to analyze image" },
      { status: 500, headers: rateLimitHeaders(rl) }
    );
  }
}
