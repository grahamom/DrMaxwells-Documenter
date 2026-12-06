/**
 * @file aiProvider.ts
 * @author Ruaidhrí Maxwell
 * @description Pluggable server-side AI explanation adapter for Tableau calculated fields
 * and Custom SQL queries. Defaults to Gemini when GEMINI_API_KEY is configured and supports
 * swapping to Anthropic Claude, Azure OpenAI, GitHub Models, or any OpenAI-compatible
 * corporate gateway via environment variables (.env) with zero UI or parser changes.
 */

import { GoogleGenAI, Type } from '@google/genai';
import type {
  AiExplanationRequestItem,
  AiExplanationResult,
  AiProviderId,
  AiProviderStatus,
} from '../shared/tableauTypes.ts';

const BATCH_SIZE = 12;

const SYSTEM_PROMPT = [
  'You are a senior BI and analytics engineer documenting Tableau workbooks.',
  'For each calculated field formula or Custom SQL query provided, write a concise 1 to 2 sentence plain-English business explanation describing what it computes, what grain or filters it applies, and any notable caveats (such as LOD expressions, table calculations, or division guards).',
  'Do not include markdown formatting or repeat the field name. Return strictly valid JSON matching the requested schema.',
].join(' ');

function resolveProviderConfig(): {
  provider: AiProviderId;
  providerLabel: string;
  model: string;
  available: boolean;
} {
  const configured = (process.env.AI_PROVIDER || '').trim().toLowerCase() as AiProviderId | '';
  const hasGemini = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY);
  const hasAzure = Boolean(
    process.env.AZURE_OPENAI_ENDPOINT &&
      process.env.AZURE_OPENAI_API_KEY &&
      process.env.AZURE_OPENAI_DEPLOYMENT
  );
  const hasGithub = Boolean(process.env.GITHUB_MODELS_TOKEN);
  const hasOpenAiCompat = Boolean(process.env.OPENAI_BASE_URL && process.env.OPENAI_API_KEY);

  const chosen: AiProviderId =
    configured &&
    ['gemini', 'anthropic', 'azure_openai', 'github_models', 'openai_compatible'].includes(
      configured
    )
      ? configured
      : hasAnthropic
        ? 'anthropic'
        : hasAzure
          ? 'azure_openai'
          : hasGithub
            ? 'github_models'
            : hasOpenAiCompat
              ? 'openai_compatible'
              : 'gemini';

  switch (chosen) {
    case 'anthropic':
      return {
        provider: 'anthropic',
        providerLabel: 'Anthropic Claude',
        model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-20250514',
        available: hasAnthropic,
      };
    case 'azure_openai':
      return {
        provider: 'azure_openai',
        providerLabel: 'Azure OpenAI',
        model: process.env.AZURE_OPENAI_DEPLOYMENT || 'gpt-4o-mini',
        available: hasAzure,
      };
    case 'github_models':
      return {
        provider: 'github_models',
        providerLabel: 'GitHub Models',
        model: process.env.GITHUB_MODELS_MODEL || 'gpt-4o-mini',
        available: hasGithub,
      };
    case 'openai_compatible':
      return {
        provider: 'openai_compatible',
        providerLabel: 'OpenAI-Compatible Gateway',
        model: process.env.AI_MODEL || 'gpt-4o-mini',
        available: hasOpenAiCompat,
      };
    case 'gemini':
    default:
      return {
        provider: 'gemini',
        providerLabel: 'Gemini',
        model: 'gemini-4-hydrogen',
        available: hasGemini,
      };
  }
}

export function getAiProviderStatus(): AiProviderStatus {
  const cfg = resolveProviderConfig();
  return {
    available: cfg.available,
    provider: cfg.provider,
    providerLabel: cfg.providerLabel,
    model: cfg.model,
  };
}

function buildUserPrompt(items: AiExplanationRequestItem[]): string {
  const serialized = items.map((item) => ({
    id: item.id,
    kind: item.kind,
    name: item.name,
    datasource: item.datasourceName,
    datatype: item.datatype ?? 'unknown',
    code: item.code.slice(0, 2500),
  }));
  return `Explain each of these Tableau definitions in plain English. Return JSON as {"explanations":[{"id":"...","summary":"..."}]}.\n\n${JSON.stringify(
    serialized,
    null,
    2
  )}`;
}

async function explainWithGemini(
  items: AiExplanationRequestItem[],
  model: string
): Promise<AiExplanationResult[]> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Set GEMINI_API_KEY or switch AI_PROVIDER in .env.'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'tableau-documenter',
      },
    },
  });

  const response = await ai.models.generateContent({
    model,
    contents: buildUserPrompt(items),
    config: {
      systemInstruction: SYSTEM_PROMPT,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          explanations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                summary: { type: Type.STRING },
              },
              required: ['id', 'summary'],
            },
          },
        },
        required: ['explanations'],
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  const parsed = JSON.parse(rawText || '{"explanations":[]}') as {
    explanations?: Array<{ id: string; summary: string }>;
  };

  return (parsed.explanations ?? []).map((e) => ({
    id: e.id,
    summary: e.summary,
    provider: 'Gemini',
    model,
  }));
}

/**
 * Anthropic Claude Messages API adapter (ready for work v1 credentials).
 * Activated when AI_PROVIDER=anthropic and ANTHROPIC_API_KEY is set.
 */
async function explainWithAnthropic(
  items: AiExplanationRequestItem[],
  model: string
): Promise<AiExplanationResult[]> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error('ANTHROPIC_API_KEY is required when AI_PROVIDER="anthropic".');
  }

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 1800,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: buildUserPrompt(items) }],
    }),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Anthropic API error (${res.status}): ${errBody.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    content?: Array<{ type: string; text?: string }>;
  };
  const textBlock = data.content?.find((c) => c.type === 'text')?.text ?? '{}';
  const jsonMatch = /\{[\s\S]*\}/.exec(textBlock);
  const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : '{"explanations":[]}') as {
    explanations?: Array<{ id: string; summary: string }>;
  };

  return (parsed.explanations ?? []).map((e) => ({
    id: e.id,
    summary: e.summary,
    provider: 'Anthropic Claude',
    model,
  }));
}

/**
 * OpenAI-compatible Chat Completions adapter covering Azure OpenAI,
 * GitHub Models, and internal enterprise LLM gateways.
 */
async function explainWithOpenAiCompatible(
  items: AiExplanationRequestItem[],
  provider: AiProviderId,
  providerLabel: string,
  model: string
): Promise<AiExplanationResult[]> {
  let url = '';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (provider === 'azure_openai') {
    const endpoint = (process.env.AZURE_OPENAI_ENDPOINT || '').replace(/\/+$/, '');
    const apiKey = process.env.AZURE_OPENAI_API_KEY || '';
    const deployment = process.env.AZURE_OPENAI_DEPLOYMENT || model;
    const apiVersion = process.env.AZURE_OPENAI_API_VERSION || '2024-08-01-preview';
    if (!endpoint || !apiKey || !deployment) {
      throw new Error(
        'AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_API_KEY, and AZURE_OPENAI_DEPLOYMENT are required.'
      );
    }
    url = `${endpoint}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(apiVersion)}`;
    headers['api-key'] = apiKey;
  } else if (provider === 'github_models') {
    const token = process.env.GITHUB_MODELS_TOKEN || '';
    if (!token) {
      throw new Error('GITHUB_MODELS_TOKEN is required when AI_PROVIDER="github_models".');
    }
    url = 'https://models.inference.ai.azure.com/chat/completions';
    headers['Authorization'] = `Bearer ${token}`;
  } else {
    const base = (process.env.OPENAI_BASE_URL || '').replace(/\/+$/, '');
    const apiKey = process.env.OPENAI_API_KEY || '';
    if (!base || !apiKey) {
      throw new Error('OPENAI_BASE_URL and OPENAI_API_KEY are required.');
    }
    url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: buildUserPrompt(items) },
      ],
    }),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`${providerLabel} API error (${res.status}): ${errBody.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content ?? '{"explanations":[]}';
  const parsed = JSON.parse(content) as {
    explanations?: Array<{ id: string; summary: string }>;
  };

  return (parsed.explanations ?? []).map((e) => ({
    id: e.id,
    summary: e.summary,
    provider: providerLabel,
    model,
  }));
}

/**
 * Generates plain-English summaries for undocumented Tableau calculated fields
 * and Custom SQL queries using whichever AI provider is active on the server.
 */
export async function explainTableauItems(
  items: AiExplanationRequestItem[]
): Promise<AiExplanationResult[]> {
  if (items.length === 0) return [];
  const cfg = resolveProviderConfig();
  const allResults: AiExplanationResult[] = [];

  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    const chunk = items.slice(i, i + BATCH_SIZE);
    let chunkResults: AiExplanationResult[] = [];

    if (cfg.provider === 'gemini') {
      chunkResults = await explainWithGemini(chunk, cfg.model);
    } else if (cfg.provider === 'anthropic') {
      chunkResults = await explainWithAnthropic(chunk, cfg.model);
    } else {
      chunkResults = await explainWithOpenAiCompatible(
        chunk,
        cfg.provider,
        cfg.providerLabel,
        cfg.model
      );
    }
    allResults.push(...chunkResults);
  }

  return allResults;
}
