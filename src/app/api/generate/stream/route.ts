import { NextRequest } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { generateAIText, getGeminiApiKey } from "@/lib/gemini";
import { CONTENT_TEMPLATES } from "@/lib/mockData";
import { checkRateLimit, getClientIp, rateLimitHeaders } from "@/lib/rate-limit";
import { getServerSession } from "@/lib/auth";
import { recordTelemetry } from "@/lib/telemetry";

export const dynamic = "force-dynamic";

/**
 * True Server-Sent Events (SSE) token streaming endpoint.
 * Streams live Gemini tokens via `generateContentStream()` when GEMINI_API_KEY is set,
 * or progressively streams simulated tokens so TTFT UX works out of the box.
 */
export async function POST(req: NextRequest) {
  const start = Date.now();
  const requestId = req.headers.get("x-request-id") || crypto.randomUUID();
  const session = getServerSession();
  const ip = getClientIp(req);

  const rl = await checkRateLimit({
    key: `gen-stream:${session.isGuest ? ip : session.userId}`,
    plan: session.plan,
  });

  if (!rl.allowed) {
    return new Response(
      JSON.stringify({ error: "Rate limit exceeded. Please wait a moment and retry." }),
      {
        status: 429,
        headers: { "Content-Type": "application/json", ...rateLimitHeaders(rl) },
      }
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), { status: 400 });
  }

  const { templateId, prompt, fields, customApiKey } = body;
  let fullPrompt = prompt || "";
  let systemInstruction = "You are a versatile, high-caliber AI assistant.";
  let costCredits = 3;

  if (templateId) {
    const template = CONTENT_TEMPLATES.find((t) => t.id === templateId);
    if (template) {
      systemInstruction = template.systemPrompt;
      costCredits = template.costCredits;
      if (fields && Object.keys(fields).length > 0) {
        const desc = Object.entries(fields)
          .map(([k, v]) => `${k}: ${v}`)
          .join("\n");
        fullPrompt = `Please fulfill the following task based on these parameters:\n${desc}\n\nTask: ${template.name}`;
      }
    }
  }

  if (!fullPrompt.trim()) {
    return new Response(JSON.stringify({ error: "Prompt or template fields are required" }), {
      status: 400,
    });
  }

  const encoder = new TextEncoder();
  const apiKey = getGeminiApiKey(customApiKey);

  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      let usedModel = apiKey ? "gemini-1.5-flash" : "gemini-simulator-stream-v1";
      let simulated = !apiKey;

      try {
        sendEvent("meta", { requestId, model: usedModel, simulated, creditsCost: costCredits });

        if (apiKey) {
          try {
            const genAI = new GoogleGenerativeAI(apiKey);
            const model = genAI.getGenerativeModel({
              model: "gemini-1.5-flash",
              systemInstruction,
            });
            const result = await model.generateContentStream(fullPrompt);
            for await (const chunk of result.stream) {
              const delta = chunk.text();
              if (delta) sendEvent("token", { delta });
            }
            sendEvent("done", { model: usedModel, simulated: false });
            recordTelemetry({
              requestId,
              route: "/api/generate/stream",
              method: "POST",
              status: 200,
              durationMs: Date.now() - start,
              userId: session.userId,
              simulated: false,
            });
            controller.close();
            return;
          } catch (err: any) {
            console.warn("Gemini stream failed, falling back to simulated stream:", err?.message);
            usedModel = "gemini-simulator-stream-v1";
            simulated = true;
          }
        }

        // Progressive word-chunk fallback stream
        const fallback = await generateAIText({ prompt: fullPrompt, systemInstruction });
        const words = fallback.text.split(/(\s+)/);
        for (let i = 0; i < words.length; i += 3) {
          const delta = words.slice(i, i + 3).join("");
          sendEvent("token", { delta });
          await new Promise((r) => setTimeout(r, 22));
        }
        sendEvent("done", { model: usedModel, simulated: true });
        recordTelemetry({
          requestId,
          route: "/api/generate/stream",
          method: "POST",
          status: 200,
          durationMs: Date.now() - start,
          userId: session.userId,
          simulated: true,
        });
      } catch (err: any) {
        sendEvent("error", { message: err?.message || "Streaming error" });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Request-Id": requestId,
      ...rateLimitHeaders(rl),
    },
  });
}
