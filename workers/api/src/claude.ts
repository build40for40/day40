const MODEL = 'claude-sonnet-5-5';

/** Calls Claude and forces it to answer through one tool, so the result is always structured JSON. */
export async function askForJson<T>(
  apiKey: string,
  system: string,
  user: string,
  tool: { name: string; description: string; input_schema: Record<string, unknown> },
  maxTokens = 6000,
): Promise<T> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: user }],
      tools: [tool],
      tool_choice: { type: 'tool', name: tool.name },
    }),
  });
  if (!res.ok) throw new Error(`Claude answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = (await res.json()) as { content: { type: string; input?: unknown }[] };
  const block = body.content.find((b) => b.type === 'tool_use');
  if (!block?.input) throw new Error('Claude did not answer with the expected tool.');
  return block.input as T;
}
