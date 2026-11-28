const DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b";
const RETIRED_GROQ_MODELS = new Set([
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
]);
const MAX_GROQ_ATTEMPTS = 9;
let warnedAboutMultipleGroqModels = false;
let warnedAboutTooManyGroqApiKeys = false;

export type GroqChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

type GroqCompletion = {
  choices?: Array<{ message?: { content?: string | null } }>;
};

type GroqFailure = {
  status?: number;
  networkError: boolean;
};

export class GroqFailoverError extends Error {
  constructor(
    readonly failures: GroqFailure[],
    readonly attempts: number,
  ) {
    super("All configured Groq key/model combinations failed");
    this.name = "GroqFailoverError";
  }
}

function parseList(...values: Array<string | undefined>) {
  return Array.from(new Set(
    values
      .flatMap((value) => value?.split(/[,\r\n]+/) || [])
      .map((value) => value.trim())
      .filter(Boolean),
  ));
}

function getNumberedEnvironmentValues(prefix: "GROQ_API_KEY" | "GROQ_MODEL") {
  const numberedValues = Object.entries(process.env)
    .flatMap(([name, value]) => {
      const match = name.match(new RegExp(`^${prefix}_(\\d+)$`));
      return match && value ? [{ index: Number(match[1]), value }] : [];
    })
    .sort((left, right) => left.index - right.index)
    .map(({ value }) => value);
  return numberedValues;
}

export function getGroqApiKeys() {
  const apiKeys = parseList(
    ...getNumberedEnvironmentValues("GROQ_API_KEY"),
    process.env.GROQ_API_KEYS,
    process.env.GROQ_API_KEY,
  );
  if (apiKeys.length > MAX_GROQ_ATTEMPTS && !warnedAboutTooManyGroqApiKeys) {
    console.warn(`Titan Bot uses at most ${MAX_GROQ_ATTEMPTS} Groq API keys`);
    warnedAboutTooManyGroqApiKeys = true;
  }
  return apiKeys.slice(0, MAX_GROQ_ATTEMPTS);
}

export function getGroqModel() {
  const configuredModels = parseList(
    process.env.GROQ_MODEL,
    ...getNumberedEnvironmentValues("GROQ_MODEL"),
    process.env.GROQ_MODELS,
  );
  const activeModels = configuredModels.filter((model) => !RETIRED_GROQ_MODELS.has(model));
  for (const retiredModel of configuredModels.filter((model) => RETIRED_GROQ_MODELS.has(model))) {
    console.warn(`Titan Bot is ignoring retired Groq model "${retiredModel}"`);
  }
  if (activeModels.length > 1 && !warnedAboutMultipleGroqModels) {
    console.warn("Titan Bot is using only the first configured Groq model for all API keys");
    warnedAboutMultipleGroqModels = true;
  }
  return activeModels[0] ?? DEFAULT_GROQ_MODEL;
}

export async function requestGroqCompletion(
  apiKeys: string[],
  model: string,
  messages: GroqChatMessage[],
): Promise<GroqCompletion> {
  const disabledKeys = new Set<string>();
  const failures: GroqFailure[] = [];
  let attempts = 0;

  for (const apiKey of apiKeys) {
    if (disabledKeys.has(apiKey)) continue;
    if (attempts >= MAX_GROQ_ATTEMPTS) break;
    attempts += 1;

    let response: Response;
    try {
      response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ model, messages, max_completion_tokens: 500 }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      failures.push({ networkError: true });
      continue;
    }

    if (!response.ok) {
      failures.push({ status: response.status, networkError: false });
      if (response.status === 401 || response.status === 403) {
        disabledKeys.add(apiKey);
      } else if (response.status === 400 || response.status === 404) {
        break;
      }
      continue;
    }

    try {
      const completion: GroqCompletion = await response.json();
      if (completion.choices?.[0]?.message?.content?.trim()) return completion;
    } catch {
      failures.push({ status: response.status, networkError: false });
      continue;
    }
    failures.push({ status: response.status, networkError: false });
  }

  throw new GroqFailoverError(failures, attempts);
}
