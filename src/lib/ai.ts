import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

// Server-side only. Requires ANTHROPIC_API_KEY in the environment.
const MODEL = "claude-opus-5-5";
export const aiEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY);

let client: Anthropic | null = null;
function anthropic() {
  client ??= new Anthropic();
  return client;
}

const LANG = { ru: "Russian", kk: "Kazakh", en: "English" } as const;
type Lang = keyof typeof LANG;

const DealDraft = z.object({
  title: z.string().describe("Short deal title, e.g. 'Угловая кухня 3,2 м, МДФ эмаль'"),
  category: z.enum(["kitchen", "cabinet_furniture"]),
  total_estimate_kzt: z.number().describe("Total price estimate in KZT for Astana, whole number"),
  summary: z.string().describe("2-3 sentence description of the order for the workshop"),
  stages: z.array(
    z.object({
      template_code: z.enum(["measure", "design", "materials", "production", "delivery"]),
      share_percent: z.number().describe("Share of the total for this stage, all five sum to 100"),
      criteria: z.array(z.object({ item: z.string(), method: z.string() })).describe("2-4 concrete, checkable acceptance criteria"),
    }),
  ),
  questions: z.array(z.string()).describe("Up to 3 short questions the customer should clarify with the workshop"),
});
export type DealDraft = z.infer<typeof DealDraft>;

const SYSTEM = `You help customers of Senim, a safe-deal platform for custom furniture in Astana, Kazakhstan.
The customer describes an order in their own words. Turn it into a draft deal with exactly five stages:
measure, design (3D project and specification), materials (purchase on receipts), production (in the workshop), delivery (delivery and installation).
Acceptance criteria are what an independent technical expert will later check in a dispute, so make each one concrete and verifiable
(dimensions, materials, hardware brand, colour, finish quality), with how it is checked (photo, document, on-site check).
If the customer gives a budget, keep the total close to it; otherwise estimate typical Astana prices in KZT.
Do not invent facts the customer did not give: put open points into "questions". Reply in the customer's language.`;

export async function draftDeal(description: string, locale: Lang, budget?: number): Promise<DealDraft | null> {
  const res = await anthropic().beta.messages.parse({
    model: MODEL,
    max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    output_config: { format: betaZodOutputFormat(DealDraft), effort: "low" },
    messages: [
      {
        role: "user",
        content: `Interface language: ${LANG[locale]}.\nBudget: ${budget ? `${budget} KZT` : "not given"}.\nOrder description:\n${description}`,
      },
    ],
  });
  if (res.stop_reason === "refusal") return null;
  return res.parsed_output ?? null;
}

const Translations = z.object({ ru: z.string(), kk: z.string(), en: z.string() });

export async function translateDescription(text: string, from: Lang): Promise<z.infer<typeof Translations> | null> {
  const res = await anthropic().beta.messages.parse({
    model: MODEL,
    max_tokens: 3000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system:
      "Translate a furniture workshop's profile description into Russian, Kazakh and English. Keep the meaning, tone and any numbers; use natural, professional wording a local customer would trust. Return the original text unchanged in its own language field.",
    output_config: { format: betaZodOutputFormat(Translations), effort: "low" },
    messages: [{ role: "user", content: `Source language: ${LANG[from]}.\n\n${text}` }],
  });
  if (res.stop_reason === "refusal") return null;
  return res.parsed_output ?? null;
}
