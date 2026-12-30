import http from "node:http";

const BASE_URL = "http://localhost:3000";

async function runTests() {
  console.log("=================================================");
  console.log("🚀 Starting Aetheris Automated Integration Tests");
  console.log("=================================================\n");

  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      process.stdout.write(`⏳ Testing: ${name}... `);
      await fn();
      console.log("✅ PASSED");
      passed++;
    } catch (err) {
      console.log(`❌ FAILED: ${err.message}`);
      failed++;
    }
  }

  // 1. Landing Page Test
  await test("GET / (Landing Page)", async () => {
    const res = await fetch(`${BASE_URL}/`);
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
    const text = await res.text();
    if (!text.includes("Aetheris") && !text.includes("Palash")) {
      throw new Error("Landing page content missing expected brand strings");
    }
  });

  // 2. Dashboard Route
  await test("GET /dashboard (SaaS Dashboard)", async () => {
    const res = await fetch(`${BASE_URL}/dashboard`);
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
  });

  // 3. AI Text Generation API
  await test("POST /api/generate (LLM Text Inference)", async () => {
    const res = await fetch(`${BASE_URL}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        templateId: "blog-article",
        fields: {
          topic: "Next.js 14 and Cloudinary Media Architecture",
          keywords: "SaaS, Cloud, AI",
          tone: "Informative & Authoritative",
        },
      }),
    });
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
    const data = await res.json();
    if (!data.success || !data.text || typeof data.text !== "string") {
      throw new Error("Invalid response payload from /api/generate");
    }
  });

  // 4. Multi-Turn AI Chat API
  await test("POST /api/chat (Assistant Inference)", async () => {
    const res = await fetch(`${BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", content: "Explain Cloudinary URL transformations" }],
        role: "Principal Architect",
      }),
    });
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
    const data = await res.json();
    if (!data.success || !data.message?.content) {
      throw new Error("Invalid chat response payload");
    }
  });

  // 5. Cloudinary Upload API (Remote URL Ingestion)
  await test("POST /api/cloudinary/upload (Media Ingestion)", async () => {
    const res = await fetch(`${BASE_URL}/api/cloudinary/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?w=600",
      }),
    });
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
    const data = await res.json();
    if (!data.success || !data.asset?.secureUrl) {
      throw new Error("Failed to return Cloudinary asset structure");
    }
  });

  // 6. Cloudinary Dynamic Transformation API
  await test("POST /api/cloudinary/transform (URL Generator)", async () => {
    const res = await fetch(`${BASE_URL}/api/cloudinary/transform`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        publicId: "samples/balloons",
        options: {
          crop: "fill",
          aspectRatio: "16:9",
          format: "webp",
          quality: "auto",
          gravity: "auto",
        },
      }),
    });
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
    const data = await res.json();
    if (!data.success || !data.transformedUrl.includes("res.cloudinary.com")) {
      throw new Error("Failed to generate transformed Cloudinary URL");
    }
  });

  // 7. Gemini Multimodal Vision API
  await test("POST /api/vision (Image Analysis)", async () => {
    const res = await fetch(`${BASE_URL}/api/vision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        imageUrl: "https://res.cloudinary.com/demo/image/upload/sample.jpg",
      }),
    });
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
    const data = await res.json();
    if (!data.success || !data.analysis?.caption || !Array.isArray(data.analysis?.tags)) {
      throw new Error("Failed to receive image analysis structure");
    }
  });

  // 8. User Credits & Plan Management API
  await test("GET & POST /api/user/credits (Credit System)", async () => {
    const getRes = await fetch(`${BASE_URL}/api/user/credits`);
    if (getRes.status !== 200) throw new Error(`GET failed with ${getRes.status}`);
    const getData = await getRes.json();
    if (!getData.subscription?.creditsRemaining) {
      throw new Error("Credit structure missing in GET");
    }

    const postRes = await fetch(`${BASE_URL}/api/user/credits`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "refill", amount: 500 }),
    });
    if (postRes.status !== 200) throw new Error(`POST refill failed with ${postRes.status}`);
  });

  // 9. RAG Knowledge Base Route + Ingest + Query + Chat Grounding
  await test("GET /dashboard/knowledge-base (RAG UI Page)", async () => {
    const res = await fetch(`${BASE_URL}/dashboard/knowledge-base`);
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
  });

  await test("POST /api/rag/ingest & /api/rag/query (Full RAG Loop)", async () => {
    const ingestRes = await fetch(`${BASE_URL}/api/rag/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Aetheris Caching Spec",
        content:
          "Aetheris uses Upstash Redis sliding-window rate limiting with 20 requests per minute on Free tier and 120 requests per minute on Pro tier. Prompt caches use SHA-256 keys derived from templateId and normalized parameters.",
      }),
    });
    if (ingestRes.status !== 200) throw new Error(`Ingest failed with ${ingestRes.status}`);
    const ingestData = await ingestRes.json();
    if (!ingestData.success || !ingestData.chunks?.length) {
      throw new Error("No chunks returned from /api/rag/ingest");
    }

    const queryRes = await fetch(`${BASE_URL}/api/rag/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: "What is the Free tier rate limit in Aetheris?",
        chunks: ingestData.chunks,
        topK: 2,
      }),
    });
    if (queryRes.status !== 200) throw new Error(`Query failed with ${queryRes.status}`);
    const queryData = await queryRes.json();
    if (!queryData.success || !queryData.answer || !queryData.sources?.length) {
      throw new Error("RAG query missing grounded answer or citations");
    }
    if (!queryData.answer.includes("20 requests per minute")) {
      throw new Error(`Expected retrieved fact in answer, got: ${queryData.answer}`);
    }
  });

  await test("POST /api/chat with ragEnabled=true (Copilot Grounding)", async () => {
    const res = await fetch(`${BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", content: "What accuracy did Palash achieve in Plant Disease Recognition?" }],
        ragEnabled: true,
      }),
    });
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
    const data = await res.json();
    if (!data.success || !data.sources?.length) {
      throw new Error("Expected RAG sources in /api/chat response");
    }
  });

  // 10. v2.0 Production Upgrades Verification
  await test("GET /api/health & /dashboard/system (Observability Console)", async () => {
    const [hRes, pRes] = await Promise.all([
      fetch(`${BASE_URL}/api/health`),
      fetch(`${BASE_URL}/dashboard/system`),
    ]);
    if (hRes.status !== 200) throw new Error(`Health failed: ${hRes.status}`);
    if (pRes.status !== 200) throw new Error(`System page failed: ${pRes.status}`);
    const h = await hRes.json();
    if (!h.subsystems?.database || !h.subsystems?.redis || !h.subsystems?.encryption) {
      throw new Error("Missing subsystem status keys");
    }
  });

  await test("SSRF Protection on /api/cloudinary/upload & /api/vision", async () => {
    const r1 = await fetch(`${BASE_URL}/api/cloudinary/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "http://169.254.169.254/latest/meta-data/" }),
    });
    if (r1.status !== 400) throw new Error(`Expected 400 SSRF block on upload, got ${r1.status}`);
    const r2 = await fetch(`${BASE_URL}/api/vision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageUrl: "http://127.0.0.1:8080/internal" }),
    });
    if (r2.status !== 400) throw new Error(`Expected 400 SSRF block on vision, got ${r2.status}`);
  });

  await test("POST /api/generate Prompt Cache HIT + Rate-Limit Headers", async () => {
    const payload = { templateId: "linkedin-post", fields: { topic: "Cache Verification Test" } };
    const r1 = await fetch(`${BASE_URL}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!r1.headers.get("x-ratelimit-limit")) throw new Error("Missing X-RateLimit-Limit header");
    const r2 = await fetch(`${BASE_URL}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (r2.headers.get("x-cache") !== "HIT") {
      throw new Error(`Expected X-Cache: HIT on duplicate prompt, got ${r2.headers.get("x-cache")}`);
    }
  });

  await test("POST /api/generate/stream (True SSE Token Streaming)", async () => {
    const res = await fetch(`${BASE_URL}/api/generate/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "Write a short summary about Next.js blog articles" }),
    });
    if (res.status !== 200) throw new Error(`Stream failed: ${res.status}`);
    if (!res.headers.get("content-type")?.includes("text/event-stream")) {
      throw new Error("Expected text/event-stream content-type");
    }
    const text = await res.text();
    if (!text.includes("event: token") || !text.includes("event: done")) {
      throw new Error("Stream missing token or done SSE events");
    }
  });

  await test("POST /api/webhooks/stripe (Idempotency Replay Guard)", async () => {
    const evt = {
      id: `evt_test_${Date.now()}`,
      type: "checkout.session.completed",
      data: { object: { metadata: { userId: "demo-tenant", credits: 50 } } },
    };
    const r1 = await fetch(`${BASE_URL}/api/webhooks/stripe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(evt),
    });
    const d1 = await r1.json();
    if (d1.idempotentReplay !== false) throw new Error("First webhook should not be replay");
    const r2 = await fetch(`${BASE_URL}/api/webhooks/stripe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(evt),
    });
    const d2 = await r2.json();
    if (d2.idempotentReplay !== true) throw new Error("Second webhook must be flagged as replay");
  });

  await test("POST /api/cloudinary/sign & /api/jobs (Signed Uploads + Async Queue)", async () => {
    const signRes = await fetch(`${BASE_URL}/api/cloudinary/sign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subfolder: "tests" }),
    });
    if (signRes.status !== 200) throw new Error(`Sign failed: ${signRes.status}`);
    const jobRes = await fetch(`${BASE_URL}/api/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobType: "rag_reindex" }),
    });
    if (jobRes.status !== 202) throw new Error(`Expected 202 Accepted for job, got ${jobRes.status}`);
  });

  await test("POST /api/auth/register & /api/auth/session (scrypt + HMAC Cookie)", async () => {
    const email = `tester-${Date.now()}@aetheris.ai`;
    const reg = await fetch(`${BASE_URL}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Test Architect", email, password: "StrongPassword123" }),
    });
    if (reg.status !== 200) throw new Error(`Register failed: ${reg.status}`);
    const setCookie = reg.headers.get("set-cookie") || "";
    if (!setCookie.includes("aetheris_session=")) throw new Error("Missing session cookie");
    const cookieHeader = setCookie.split(";")[0];
    const sess = await fetch(`${BASE_URL}/api/auth/session`, {
      headers: { Cookie: cookieHeader },
    });
    const sData = await sess.json();
    if (!sData.authenticated || sData.user.email !== email) {
      throw new Error("Session verification failed");
    }
  });

  console.log("\n=================================================");
  console.log(`📊 Test Results: ${passed} Passed, ${failed} Failed`);
  console.log("=================================================\n");

  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Fatal test runner error:", err);
  process.exit(1);
});
