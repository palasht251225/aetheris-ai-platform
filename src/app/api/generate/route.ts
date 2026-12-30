import { NextRequest, NextResponse } from "next/server";
import { generateAIText } from "@/lib/gemini";
import { CONTENT_TEMPLATES } from "@/lib/mockData";
import { checkRateLimit, getClientIp, rateLimitHeaders } from "@/lib/rate-limit";
import { buildPromptCacheKey, getCachedValue, setCachedValue } from "@/lib/cache";
import { getServerSession } from "@/lib/auth";
import { recordTelemetry } from "@/lib/telemetry";

export async function POST(req: NextRequest) {
  const start = Date.now();
  const requestId = req.headers.get("x-request-id") || crypto.randomUUID();
  const session = getServerSession();
  const ip = getClientIp(req);

  const rl = await checkRateLimit({
    key: `generate:${session.isGuest ? ip : session.userId}`,
    plan: session.plan,
  });

  if (!rl.allowed) {
    recordTelemetry({
      requestId,
      route: "/api/generate",
      method: "POST",
      status: 429,
      durationMs: Date.now() - start,
      userId: session.userId,
    });
    return NextResponse.json(
      { error: "Rate limit exceeded. Please retry shortly." },
      { status: 429, headers: rateLimitHeaders(rl) }
    );
  }

  try {
    const body = await req.json();
    const { templateId, prompt, fields, customApiKey, skipCache } = body;

    let fullPrompt = prompt || "";
    let systemInstruction = "You are a versatile, high-caliber AI assistant.";
    let costCredits = 3;

    if (templateId) {
      const template = CONTENT_TEMPLATES.find((t) => t.id === templateId);
      if (template) {
        systemInstruction = template.systemPrompt;
        costCredits = template.costCredits;

        if (fields && Object.keys(fields).length > 0) {
          const fieldDescriptions = Object.entries(fields)
            .map(([key, val]) => `${key}: ${val}`)
            .join("\n");
          fullPrompt = `Please fulfill the following task based on these parameters:\n${fieldDescriptions}\n\nTask: ${template.name}`;
        }
      }
    }

    if (!fullPrompt.trim()) {
      return NextResponse.json(
        { error: "Prompt or template fields are required" },
        { status: 400, headers: rateLimitHeaders(rl) }
      );
    }

    // Check SHA-256 prompt cache (bypass when using custom BYOK key)
    const cacheKey = buildPromptCacheKey("generate", {
      templateId: templateId || "raw",
      prompt: fullPrompt.trim(),
    });

    if (!skipCache && !customApiKey) {
      const cached = await getCachedValue<{
        text: string;
        simulated: boolean;
        model: string;
      }>(cacheKey);

      if (cached.value) {
        recordTelemetry({
          requestId,
          route: "/api/generate",
          method: "POST",
          status: 200,
          durationMs: Date.now() - start,
          userId: session.userId,
          cacheStatus: "HIT",
          simulated: cached.value.simulated,
        });
        return NextResponse.json(
          {
            success: true,
            text: cached.value.text,
            simulated: cached.value.simulated,
            model: cached.value.model,
            creditsCost: costCredits,
            cached: true,
            cacheBackend: cached.backend,
            timestamp: new Date().toISOString(),
          },
          {
            headers: {
              ...rateLimitHeaders(rl),
              "X-Cache": "HIT",
              "X-Request-Id": requestId,
            },
          }
        );
      }
    }

    const result = await generateAIText({
      prompt: fullPrompt,
      systemInstruction,
      customApiKey,
    });

    if (!customApiKey) {
      await setCachedValue(cacheKey, result, 600);
    }

    recordTelemetry({
      requestId,
      route: "/api/generate",
      method: "POST",
      status: 200,
      durationMs: Date.now() - start,
      userId: session.userId,
      cacheStatus: skipCache || customApiKey ? "BYPASS" : "MISS",
      simulated: result.simulated,
    });

    return NextResponse.json(
      {
        success: true,
        text: result.text,
        simulated: result.simulated,
        model: result.model,
        creditsCost: costCredits,
        cached: false,
        timestamp: new Date().toISOString(),
      },
      {
        headers: {
          ...rateLimitHeaders(rl),
          "X-Cache": skipCache || customApiKey ? "BYPASS" : "MISS",
          "X-Request-Id": requestId,
        },
      }
    );
  } catch (error: any) {
    console.error("API /api/generate error:", error);
    recordTelemetry({
      requestId,
      route: "/api/generate",
      method: "POST",
      status: 500,
      durationMs: Date.now() - start,
      userId: session.userId,
    });
    return NextResponse.json(
      { error: error?.message || "Failed to generate content" },
      { status: 500, headers: rateLimitHeaders(rl) }
    );
  }
}
