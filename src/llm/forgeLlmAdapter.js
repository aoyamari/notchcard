import { chat, list } from '@forge/llm';
import sql from '@forge/sql';
import { CLASSIFICATION_TOOL_SCHEMA, isClassification } from '../classifier/classifier.js';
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

      const choices = response?.choices;
      const choice = Array.isArray(choices) && choices.length === 1 ? choices[0] : null;
      const calls = choice?.message?.tool_calls;
      const call = Array.isArray(calls) && calls.length === 1 ? calls[0] : null;
      if (!call || choice.message.refusal || (choice.finish_reason && choice.finish_reason !== 'tool_calls')
          || (call.type && call.type !== 'function')
          || call.function?.name !== CLASSIFICATION_TOOL_SCHEMA.function.name) {
        return { error: 'Invalid classification tool response.', quota };
      }
      const args = call.function.arguments;
      const result = typeof args === 'string' ? JSON.parse(args) : args;
      if (!isClassification(result, field)) {
        return { error: 'Invalid classification arguments.', quota };
      }
      return { result, usage: response.usage || null, quota };
    } catch {
      return { error: 'LLM request or response processing failed.', quota };
    }
  };
}
