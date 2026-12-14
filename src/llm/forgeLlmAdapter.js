import { chat, list } from '@forge/llm';
import sql from '@forge/sql';
import { DAILY_LLM_CAP, reserveLlmCall, runMigrations } from '../db/schema.js';

export const ALLOWED_MODEL = 'claude-haiku-5-5';

let migrationsEnsured = false;

async function ensureSchema() {
  if (migrationsEnsured) return;
  await runMigrations(sql);
  migrationsEnsured = true;
}

export async function listAvailableModels() {
  return list();
}

/**
 * Creates a Forge LLM client bound to claude-haiku-5-5 ONLY and protected by
 * the 200/day per-install hard cap in Forge SQL (llm_usage).
 */
export function createForgeLlmClient(dailyCap = DAILY_LLM_CAP) {
  return async function forgeLlmClient({ field, system, user, tool }) {
    await ensureSchema();
    const quota = await reserveLlmCall(sql, dailyCap);
    if (!quota.allowed) {
      return {
        capReached: true,
        count: quota.count,
        cap: quota.cap,
      };
    }

    try {
      const response = await chat({
        model: ALLOWED_MODEL,
        temperature: 0,
        max_completion_tokens: 256,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        tools: [tool],
        tool_choice: {
          type: 'function',
          function: { name: tool.function.name },
        },
      });

      const choice = response?.choices?.[0];
      if (!choice) {
        return { error: 'Empty choices returned from @forge/llm' };
      }

      if (choice.finish_reason === 'content_filter' || choice.finish_reason === 'refusal') {
        return { error: `Moderation/refusal finish_reason=${choice.finish_reason}` };
      }

      const toolCall = choice.message?.tool_calls?.[0];
      if (toolCall?.function?.arguments) {
        const args =
          typeof toolCall.function.arguments === 'string'
            ? JSON.parse(toolCall.function.arguments)
            : toolCall.function.arguments;
        return {
          result: args,
          usage: response.usage || null,
          quota,
        };
      }

      // Fallback: parse raw JSON from assistant text if tool_calls omitted
      const rawText =
        typeof choice.message?.content === 'string'
          ? choice.message.content
          : JSON.stringify(choice.message?.content ?? '');
      const match = rawText.match(/\{[\s\S]*\}/);
      if (match) {
        return {
          result: JSON.parse(match[0]),
          usage: response.usage || null,
          quota,
        };
      }

      return { error: `No structured tool call or JSON in LLM response (finish_reason=${choice.finish_reason})` };
    } catch (err) {
      return {
        error: `${err.name || 'LlmError'}: ${err.message}`,
        quota,
      };
    }
  };
}
