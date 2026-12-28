import type { Provenance } from "@/schema";

const providerNames = { openai: "OpenAI", huggingface: "Hugging Face", compatible: "Self-hosted" } as const;

/** "OpenAI · gpt-5.4-mini", "Demo reviewer", or null on runs that predate provenance. */
export function provenanceLabel(provenance: Provenance | undefined): string | null {
  if (!provenance) return null;
  if (provenance.reviewer === "heuristic") return "Demo reviewer";
  const provider = provenance.provider ? providerNames[provenance.provider] : "Model";
  return provenance.modelId ? `${provider} · ${provenance.modelId}` : provider;
}
