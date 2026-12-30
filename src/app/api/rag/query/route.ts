import { NextRequest, NextResponse } from "next/server";
import {
  buildRagSystemContext,
  getDefaultRagSeed,
  retrieveRelevantChunks,
  synthesizeGroundedFallback,
} from "@/lib/rag";
import { generateAIText } from "@/lib/gemini";
import { RagChunk } from "@/types";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      query,
      chunks,
      topK = 4,
      customApiKey,
      generateAnswer = true,
    } = body as {
      query?: string;
      chunks?: RagChunk[];
      topK?: number;
      customApiKey?: string;
      generateAnswer?: boolean;
    };

    if (!query || !query.trim()) {
      return NextResponse.json({ error: "Query text is required" }, { status: 400 });
    }

    const searchPool: RagChunk[] =
      Array.isArray(chunks) && chunks.length > 0 ? chunks : getDefaultRagSeed().chunks;

    const safeTopK = Math.max(1, Math.min(8, Number(topK) || 4));
    const { citations, retrievalMode } = await retrieveRelevantChunks({
      query: query.trim(),
      chunks: searchPool,
      topK: safeTopK,
      customApiKey,
    });

    if (!generateAnswer) {
      return NextResponse.json({
        success: true,
        sources: citations,
        retrievalMode,
        searchedChunks: searchPool.length,
      });
    }

    const ragSystemInstruction = buildRagSystemContext(citations);
    const aiResult = await generateAIText({
      prompt: query.trim(),
      systemInstruction: ragSystemInstruction,
      customApiKey,
      temperature: 0.3,
    });

    const answer = aiResult.simulated
      ? synthesizeGroundedFallback(query.trim(), citations)
      : aiResult.text;

    return NextResponse.json({
      success: true,
      answer,
      sources: citations,
      retrievalMode,
      model: aiResult.simulated ? "grounded-extractive-rag-v1" : aiResult.model,
      simulated: aiResult.simulated,
      searchedChunks: searchPool.length,
      creditsCost: 2,
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error("API /api/rag/query error:", error);
    return NextResponse.json(
      { error: error?.message || "RAG query failed" },
      { status: 500 }
    );
  }
}
