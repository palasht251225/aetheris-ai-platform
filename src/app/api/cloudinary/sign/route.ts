import { NextRequest, NextResponse } from "next/server";
import { cloudinary, getServerCloudName, isCloudinaryConfigured } from "@/lib/cloudinary-server";
import { getServerSession } from "@/lib/auth";

/**
 * Signed Direct-to-Cloudinary Upload Endpoint.
 * Issues short-lived cryptographic upload params so browsers upload large files
 * straight to Cloudinary, bypassing Vercel's 4.5MB serverless request body limit.
 */
export async function POST(req: NextRequest) {
  try {
    const session = getServerSession();
    const body = await req.json().catch(() => ({}));
    const folder = `aetheris/${session.userId}/${(body.subfolder || "media").replace(/[^a-z0-9_-]/gi, "")}`;
    const timestamp = Math.floor(Date.now() / 1000);

    if (!isCloudinaryConfigured()) {
      return NextResponse.json({
        success: true,
        signed: false,
        cloudName: getServerCloudName(),
        uploadPreset: process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET || "ml_default",
        folder,
        timestamp,
        message: "Cloudinary API secret not configured; use unsigned demo upload preset or set CLOUDINARY_API_SECRET.",
      });
    }

    const paramsToSign = {
      timestamp,
      folder,
    };
    const signature = cloudinary.utils.api_sign_request(
      paramsToSign,
      process.env.CLOUDINARY_API_SECRET!
    );

    return NextResponse.json({
      success: true,
      signed: true,
      signature,
      timestamp,
      folder,
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
      apiKey: process.env.CLOUDINARY_API_KEY,
      uploadUrl: `https://api.cloudinary.com/v1_1/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload`,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Failed to sign upload" }, { status: 500 });
  }
}
