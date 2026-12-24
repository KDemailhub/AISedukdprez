import { GoogleGenAI } from '@google/genai';

export const GEMINI_TEXT_MODEL = 'gemini-helium';

let cachedAi: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAi;
}

export function extractInteractionText(interaction: any): string {
  const outputs = interaction?.outputs;
  if (!Array.isArray(outputs)) return '';
  return outputs
    .filter((o: any) => o?.type === 'text' && typeof o?.text === 'string')
    .map((o: any) => o.text)
    .join('\n')
    .trim();
}

export async function generateGeminiText(opts: {
  systemInstruction?: string;
  input: string | Array<Record<string, unknown>>;
  temperature?: number;
  maxOutputTokens?: number;
}): Promise<string> {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: GEMINI_TEXT_MODEL,
    system_instruction: opts.systemInstruction,
    input: opts.input as any,
    store: false,
    generation_config: {
      ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
      ...(opts.maxOutputTokens !== undefined ? { max_output_tokens: opts.maxOutputTokens } : {}),
    },
  });
  return extractInteractionText(interaction);
}

export async function generateGeminiJson<T = unknown>(opts: {
  systemInstruction?: string;
  input: string | Array<Record<string, unknown>>;
  schema?: Record<string, unknown>;
  temperature?: number;
}): Promise<T> {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: GEMINI_TEXT_MODEL,
    system_instruction: opts.systemInstruction,
    input: opts.input as any,
    store: false,
    ...(opts.schema
      ? {
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: opts.schema,
          } as any,
        }
      : {}),
    generation_config: {
      temperature: opts.temperature ?? 0.2,
    },
  });
  const text = extractInteractionText(interaction);
  const cleaned = text.replace(/```json\s*|\s*```/gi, '').trim();
  const match = cleaned.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  if (!match) {
    throw new Error('Model did not return valid JSON.');
  }
  return JSON.parse(match[0]) as T;
}

export async function streamGeminiText(opts: {
  systemInstruction?: string;
  input: string;
  onDelta: (delta: string) => void;
}): Promise<void> {
  const ai = getGeminiClient();
  const stream = await ai.interactions.create({
    model: GEMINI_TEXT_MODEL,
    system_instruction: opts.systemInstruction,
    input: opts.input,
    store: false,
    stream: true,
  });
  for await (const chunk of stream as AsyncIterable<any>) {
    if (chunk?.event_type === 'content.delta' && chunk?.delta?.type === 'text' && chunk.delta.text) {
      opts.onDelta(chunk.delta.text);
    }
  }
}

export async function extractPdfTextWithGemini(pdfBytes: Buffer): Promise<string> {
  const base64Pdf = pdfBytes.toString('base64');
  return generateGeminiText({
    input: [
      {
        type: 'text',
        text: 'Extract ALL text from this document accurately. Preserve headings, paragraphs, clinical callouts, and lists. Return ONLY the extracted text with no extra commentary.',
      },
      {
        type: 'document',
        data: base64Pdf,
        mime_type: 'application/pdf',
      },
    ],
    temperature: 0.1,
  });
}

export async function generateEducationalDiagramDataUrl(opts: {
  topicTitle: string;
  courseTitle?: string;
  variationHint?: string;
}): Promise<string> {
  const raw = await generateGeminiText({
    systemInstruction: `You are an expert medical & clinical illustrator. Produce a clean, publication-grade, high-contrast educational diagram as a single standalone SVG (<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 675">...</svg>).
Rules:
- Use a crisp Clinical Teal palette (#f8fbfc background, #0f8ea0 teal primary, #1372d6 clinical blue, #142634 dark slate ink, #e2eff3 soft panels).
- Never use <script>, external hrefs, or foreignObject.
- Include clear structured visual blocks, callout arrows, schematic anatomy/workflow nodes, and readable typography (system-ui, sans-serif).
- Output ONLY the raw <svg>...</svg> markup with no markdown fences or explanation.`,
    input: `Create a clean educational teaching diagram for the topic "${opts.topicTitle}"${
      opts.courseTitle ? ` in the course "${opts.courseTitle}"` : ''
    }.${opts.variationHint ? ` Visual focus: ${opts.variationHint}` : ''}`,
    temperature: 0.4,
  });

  const match = raw.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) {
    throw new Error('Could not generate diagram SVG.');
  }
  // Strip any accidental script tags or event handlers for defense-in-depth
  const safeSvg = match[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '');
  const b64 = Buffer.from(safeSvg, 'utf-8').toString('base64');
  return `data:image/svg+xml;base64,${b64}`;
}
