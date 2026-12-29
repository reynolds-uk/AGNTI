// The companies offered by name when an AI is added with a key. Every one of them is reached in the same way, so this is
// a list of names and addresses, not code; any other address may be typed on the screen.

export interface Company {
  id: string;
  name: string;
  /** Everything before `/chat/completions`. */
  root: string;
  /** Where the owner makes a key. */
  keyPage: string;
  /** Headers this company wants when asked for its models, besides the usual one. */
  listHeaders?: (key: string) => Record<string, string>;
}

export const COMPANIES: readonly Company[] = [
  { id: "openai", name: "OpenAI", root: "https://api.openai.com/v1", keyPage: "https://platform.openai.com/api-keys" },
  {
    id: "anthropic", name: "Anthropic", root: "https://api.anthropic.com/v1", keyPage: "https://platform.claude.com/settings/keys",
    listHeaders: (key) => ({ "x-api-key": key, "anthropic-version": "2023-06-01" }),
  },
  { id: "google", name: "Google", root: "https://generativelanguage.googleapis.com/v1beta/openai", keyPage: "https://aistudio.google.com/apikey" },
  { id: "mistral", name: "Mistral", root: "https://api.mistral.ai/v1", keyPage: "https://console.mistral.ai/api-keys" },
  { id: "openrouter", name: "OpenRouter", root: "https://openrouter.ai/api/v1", keyPage: "https://openrouter.ai/settings/keys" },
];
