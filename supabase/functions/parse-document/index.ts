import { getAiConfig } from "../_shared/ai-config.ts";
import { corsHeaders, requireUser, jsonResponse } from "../_shared/auth.ts";

/**
 * Preserve paragraph breaks (\n\n) so the client can split the document into
 * modules. Only collapse runs of horizontal whitespace and zero-width chars.
 */
function cleanText(text: string) {
  return text
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Remove repeating page chrome and pacing markers that add no learning value
 * (page footers, "[ Pause ]" cues). Conservative — only well-known patterns.
 */
function stripPageChrome(text: string): string {
  return text
    .replace(/Page\s+\d+\s*\|[^\n]*/gi, "")
    .replace(/\[\s*(?:Long\s+)?Pause\s*\]/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function extractPdfText(buffer: Uint8Array): Promise<{ text: string; pages: string[] }> {
  const { getDocument } = await import("https://esm.sh/pdfjs-serverless@0.3.2");
  const doc = await getDocument({ data: buffer, useSystemFonts: true }).promise;
  const pages: string[] = [];
  for (let pageIndex = 1; pageIndex <= doc.numPages; pageIndex++) {
    const page = await doc.getPage(pageIndex);
    const content = await page.getTextContent();
    const pageText = (content.items as any[])
      .map((item) => (typeof item?.str === "string" ? item.str : ""))
      .filter(Boolean)
      .join(" ");
    pages.push(cleanText(pageText));
  }
  return { pages, text: cleanText(pages.filter(Boolean).join("\n\n")) };
}

async function extractWithVisionApi(pdfBytes: Uint8Array): Promise<string> {
  const ai = getAiConfig();
  if (!ai) throw new Error("No AI API key configured for OCR fallback.");

  const base64Pdf = arrayBufferToBase64(pdfBytes.buffer);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 25000);

  const response = await fetch(ai.url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${ai.key}` },
    signal: controller.signal,
    body: JSON.stringify({
      model: ai.url.includes("googleapis.com") ? "gemini-2.5-flash" : "google/gemini-2.5-flash",
      messages: [{
        role: "user",
        content: [
          { type: "text", text: "Extract ALL text from this document. Return only the extracted text content, preserving structure and paragraphs. Do not add commentary." },
          { type: "image_url", image_url: { url: `data:application/pdf;base64,${base64Pdf}` } },
        ],
      }],
    }),
  });

  clearTimeout(timeoutId);

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Vision API error: ${response.status} ${errText}`);
  }
  const result = await response.json();
  return result.choices?.[0]?.message?.content ?? "";
}

async function extractDocxText(arrayBuffer: ArrayBuffer): Promise<string> {
  const mammoth = await import("https://esm.sh/mammoth@1.7.1");
  const { value } = await mammoth.extractRawText({ buffer: arrayBuffer });
  return cleanText(value ?? "");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const { data: rl } = await auth.svc.rpc("check_rate_limit", {
    _uid: auth.user.id,
    _action: "parse_document",
    _max_per_minute: 10,
  });
  if (rl === false) {
    return jsonResponse({ error: "Too many document parses — slow down (10/min)." }, 429);
  }

  try {
    const formData = await req.formData();
    const file = formData.get('file') as File;
    if (!file) return jsonResponse({ error: "No file provided" }, 400);

    const fileName = file.name.toLowerCase();
    const isPdf = fileName.endsWith('.pdf');
    const isDocx = fileName.endsWith('.docx');

    if (!isPdf && !isDocx) {
      return jsonResponse({ error: "Only PDF and DOCX files are supported" }, 400);
    }

    const arrayBuffer = await file.arrayBuffer();
    let extractedText = '';
    let pages: string[] | undefined;

    if (isPdf) {
      const pdf = await extractPdfText(new Uint8Array(arrayBuffer));
      extractedText = pdf.text;
      pages = pdf.pages;
      const letterCount = (extractedText.match(/[a-zA-Z]/g) || []).length;
      if (extractedText.length < 100 || letterCount < 50) {
        console.log(`Native extraction poor. Falling back to Vision API...`);
        try {
          extractedText = await extractWithVisionApi(new Uint8Array(arrayBuffer));
        } catch (ocrErr) {
          console.error("Vision API fallback failed:", ocrErr);
          if (extractedText.length < 50) {
            return jsonResponse({ error: "Could not extract text. OCR fallback also failed.", extractedLength: extractedText.length }, 400);
          }
        }
      }
    } else if (isDocx) {
      extractedText = await extractDocxText(arrayBuffer);
    }

    extractedText = stripPageChrome(extractedText);

    if (extractedText.length < 50) {
      return jsonResponse({ error: "Could not extract sufficient text.", extractedLength: extractedText.length }, 400);
    }

    return jsonResponse({
      success: true,
      text: extractedText,
      pages,
      length: extractedText.length,
      fileName: file.name,
    });
  } catch (error) {
    console.error("Document parsing error:", error);
    return jsonResponse({ error: error instanceof Error ? error.message : "Failed to parse document" }, 500);
  }
});
