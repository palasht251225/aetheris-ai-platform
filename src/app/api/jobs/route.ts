import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/auth";
import { BackgroundJobType, enqueueBackgroundJob, listJobs } from "@/lib/jobs";

const ALLOWED_TYPES: BackgroundJobType[] = [
  "rag_reindex",
  "batch_vision_audit",
  "media_optimization_report",
];

export async function GET() {
  const session = getServerSession();
  const jobs = listJobs(session.userId);
  return NextResponse.json({
    success: true,
    jobs,
    queueBackend: process.env.INNGEST_EVENT_KEY ? "inngest" : "async-local-worker",
  });
}

export async function POST(req: NextRequest) {
  try {
    const session = getServerSession();
    const body = await req.json();
    const jobType = body.jobType as BackgroundJobType;

    if (!ALLOWED_TYPES.includes(jobType)) {
      return NextResponse.json(
        { error: `Invalid jobType. Allowed: ${ALLOWED_TYPES.join(", ")}` },
        { status: 400 }
      );
    }

    const job = enqueueBackgroundJob({
      userId: session.userId,
      jobType,
      payload: body.payload || {},
    });

    return NextResponse.json({ success: true, job }, { status: 202 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Failed to enqueue job" }, { status: 500 });
  }
}
