// The companies offered by name when an AI is added with a key, and the plans that come with one. Every one of them is
// reached in the same way, so this is a list of names, addresses and facts, not code; any other address may be typed on the
// screen. They stand in the order of the alphabet: AGNTI favours none of them. What a plan costs and gives, and what its rules
// say, comes from plan-facts.ts. What stands here is what AGNTI goes by: which plans it may use, how, and with which models.

export interface PlanFacts {
  models: string;
  /** Only these are in it, where its address also names others. */
  only?: readonly string[];
  /** How to make a key that can't cost more than the plan. The owner says that it was done. */
  key: string;
  /** Its own rules that the owner has to keep. */
  rules: readonly string[];
  /** Its rules say that it may not be used from here. */
  not?: string;
}

export interface Company {
  id: string;
  name: string;
  /** Everything before `/chat/completions`. */
  root: string;
  /** Where the owner makes a key. */
  keyPage: string;
  /** For one that is paid by the month. */
  plan?: PlanFacts;
  /** Something the owner should know before adding it. */
  note?: string;
  /** Headers this company wants when asked for its models, besides the usual one. */
  listHeaders?: (key: string) => Record<string, string>;
}

export const COMPANIES: readonly Company[] = [
  {
    id: "alibaba-token-plan", name: "Alibaba Token Plan", root: "", keyPage: "https://www.alibabacloud.com/help/en/model-studio/token-plan-personal-overview",
    plan: {
      models: "Qwen, DeepSeek and GLM, among others.", key: "", rules: [],
      not: "Alibaba's rules keep this plan for coding tools that a person sits at. It must not be used behind an app of your own or for work that runs by itself, and AGNTI is both.",
    },
  },
  {
    id: "anthropic", name: "Anthropic", root: "https://api.anthropic.com/v1", keyPage: "https://platform.claude.com/settings/keys",
    listHeaders: (key) => ({ "x-api-key": key, "anthropic-version": "2023-06-01" }),
  },
  { id: "google", name: "Google", root: "https://generativelanguage.googleapis.com/v1beta/openai", keyPage: "https://aistudio.google.com/apikey" },
  {
    id: "kilo", name: "Kilo", root: "https://ai-gateway.kilo.ai/api/v1", keyPage: "https://kilo.ai/pricing/kilo-pass",
    note: "Kilo Pass gives you credits in dollars, and each use takes from them. So AGNTI counts it like any AI that is paid by use, and stops at your monthly limit.",
  },
  { id: "mistral", name: "Mistral", root: "https://api.mistral.ai/v1", keyPage: "https://console.mistral.ai/api-keys" },
  {
    id: "nano-gpt", name: "NanoGPT Pro", root: "https://api.nano-gpt.com/api/subscription/v1", keyPage: "https://nano-gpt.com/pricing",
    plan: {
      models: "Open models: GLM, DeepSeek, Kimi, MiniMax, Qwen and more. Some of them count double.",
      key: "Set the key's billing to “Subscription only” at NanoGPT. Without that, what the plan does not cover is taken from your balance.",
      rules: ["It is for personal use only. Work for a business, or on a product you sell, is against NanoGPT's terms."],
    },
  },
  {
    id: "ollama-cloud", name: "Ollama Pro or Max", root: "https://ollama.com/v1", keyPage: "https://ollama.com/settings/keys",
    plan: {
      models: "About 30 open models, among them GLM, Kimi, DeepSeek and gpt-oss.",
      key: "Buy no extra credits at Ollama. Those are used once the plan's own are gone.", rules: [],
    },
  },
  { id: "openai", name: "OpenAI", root: "https://api.openai.com/v1", keyPage: "https://platform.openai.com/api-keys" },
  { id: "openrouter", name: "OpenRouter", root: "https://openrouter.ai/api/v1", keyPage: "https://openrouter.ai/settings/keys" },
  {
    id: "synthetic", name: "Synthetic", root: "https://api.synthetic.new/v1", keyPage: "https://synthetic.new/pricing",
    plan: {
      models: "Open models: Kimi, GLM, DeepSeek, Qwen and gpt-oss.",
      key: "Look in your account at Synthetic whether use beyond the plan is charged. Every plan allows it, and Synthetic does not say whether it can be turned off.", rules: [],
    },
  },
  {
    id: "vercel-token-pass", name: "Vercel Token Pass", root: "https://ai-gateway.vercel.sh/v1", keyPage: "https://vercel.com/docs/ai-gateway/token-pass",
    plan: {
      models: "Nine open models: GLM, Kimi, DeepSeek and Amazon Ergo.",
      only: ["amazon/ergo-1.0", "deepseek/deepseek-v4.1-flash", "deepseek/deepseek-v4.1-flash-1017", "deepseek/deepseek-v4.1-flash-1214", "moonshotai/kimi-k3", "moonshotai/kimi-k3.1-pro", "zai/glm-5.3", "zai/glm-5.3-flash", "zai/glm-5.4"],
      key: "When you make the key at Vercel, turn on “Restrict to Token Pass only” under Advanced Configuration. An ordinary key goes on from your credits when the pass is used up.",
      rules: ["For business use, Vercel asks for its Pro plan as well."],
    },
  },
  {
    id: "zai-coding", name: "Z.ai GLM Coding Plan", root: "", keyPage: "https://docs.z.ai/devpack/overview",
    plan: {
      models: "GLM 5.4, 5.3 and 5.3 Flash.", key: "", rules: [],
      not: "Z.ai keeps this plan for the coding tools on its own list. AGNTI is not on it, and your plan could be held back for using it from here.",
    },
  },
];

export const companyOf = (id: string | null): Company | undefined => (id === null ? undefined : COMPANIES.find((c) => c.id === id));
/** Whether an AI with a key belongs to a plan, so that asking it adds to no bill. */
export const onPlan = (ai: { company: string | null }): boolean => companyOf(ai.company)?.plan !== undefined;
