import { NextRequest, NextResponse } from "next/server";
import { generateAIText } from "@/lib/gemini";
import {
  buildRagSystemContext,
  getDefaultRagSeed,
  retrieveRelevantChunks,
  synthesizeGroundedFallback,
} from "@/lib/rag";
import { RagChunk, RagSourceCitation } from "@/types";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { messages, customApiKey, role, ragEnabled, knowledgeChunks } = body as {
      messages: { role: string; content: string }[];
      customApiKey?: string;
      role?: string;
      ragEnabled?: boolean;
      knowledgeChunks?: RagChunk[];
    };

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return NextResponse.json(
        { error: "Valid messages array is required" },
        { status: 400 }
      );
    }

    const lastMessage = messages[messages.length - 1];
    const conversationHistory = messages
      .slice(-6)
      .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
      .join("\n\n");

    let sources: RagSourceCitation[] = [];
    let ragMode: "gemini" | "hybrid-local" | undefined;
    let ragContextBlock = "";

    if (ragEnabled) {
      const searchPool =
        Array.isArray(knowledgeChunks) && knowledgeChunks.length > 0
          ? knowledgeChunks
          : getDefaultRagSeed().chunks;

      const retrieved = await retrieveRelevantChunks({
        query: lastMessage.content,
        chunks: searchPool,
        topK: 3,
        customApiKey,
      });
      sources = retrieved.citations;
      ragMode = retrieved.retrievalMode;
      ragContextBlock = `\n\n${buildRagSystemContext(sources)}`;
    }

    const systemRole = role || "Senior AI Solutions Architect and Full-Stack Consultant";
    const prompt = `Conversation History:\n${conversationHistory}\n\nPlease respond to the user's latest query thoughtfully and concisely.`;

    const result = await generateAIText({
      prompt,
      systemInstruction: `You are Aetheris Assistant, created by Palash Tripathi and acting as a ${systemRole}. Provide crisp, practical, and highly engaging advice. Use markdown for formatting, bullet points, and code snippets where helpful.${ragContextBlock}`,
      customApiKey,
      temperature: ragEnabled ? 0.35 : 0.7,
    });

    const content =
      ragEnabled && result.simulated && sources.length > 0
        ? synthesizeGroundedFallback(lastMessage.content, sources)
        : result.text;

    return NextResponse.json({
      success: true,
      message: {
        id: `msg-${Date.now()}`,
        role: "model",
        content,
        timestamp: new Date().toISOString(),
        sources: ragEnabled ? sources : undefined,
        ragMode: ragEnabled ? ragMode : undefined,
      },
      sources: ragEnabled ? sources : [],
      ragMode,
      simulated: result.simulated,
      model: ragEnabled && result.simulated ? "grounded-rag-copilot-v1" : result.model,
      creditsCost: 1,
    });
  } catch (error: any) {
    console.error("API /api/chat error:", error);
    return NextResponse.json(
      { error: error?.message || "Chat processing failed" },
      { status: 500 }
    );
  }
}
