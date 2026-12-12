'use strict';

/**
 * Minimal OpenAI-compatible chat-completions client (works with OpenAI,
 * Azure gateways, Ollama, LM Studio, etc. — anything that speaks
 * POST {base}/chat/completions).
 *
 * Uses the global fetch (Node 18+). All failures throw AiError with a
 * machine-readable `code` so routes can map them to clean API responses.
 */

class AiError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'AiError';
    this.code = code;
  }
}

async function chatCompletion({ env, system, user, temperature = 0.3, maxTokens = 500 }) {
  if (!env.aiEnabled) throw new AiError('AI analysis is not configured', 'AI_DISABLED');

  let res;
  try {
    res = await fetch(`${env.aiBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.aiApiKey}`,
      },
      signal: AbortSignal.timeout(env.aiTimeoutMs),
      body: JSON.stringify({
        model: env.aiModel,
        temperature,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });
  } catch (err) {
    if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new AiError(`AI request timed out after ${env.aiTimeoutMs}ms`, 'AI_TIMEOUT');
    }
    throw new AiError(`AI request failed: ${err.message}`, 'AI_UNAVAILABLE');
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new AiError(`AI responded ${res.status}: ${text.slice(0, 300)}`, 'AI_UPSTREAM_ERROR');
  }

  let data;
  try {
    data = await res.json();
  } catch {
    throw new AiError('AI returned invalid JSON', 'AI_UPSTREAM_ERROR');
  }

  const text = data && data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content
    : null;
  if (!text || !String(text).trim()) {
    throw new AiError('AI returned an empty response', 'AI_UPSTREAM_ERROR');
  }

  return { text: String(text).trim(), model: (data && data.model) || env.aiModel };
}

module.exports = { chatCompletion, AiError };
