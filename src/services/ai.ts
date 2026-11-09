/**
 * Streaming bridge for the AI engine.
 *
 * The Rust side returns immediately and pushes deltas as events, so this module
 * owns the request/response correlation: every event carries the request id and
 * anything from another request is ignored.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { errorMessage, isDesktop } from "@/services/backend";
import type { AiProviderConfig, AiUsage, ChatMessage } from "@/types";

export interface ChatPayload {
  providerId: string;
  kind: string;
  baseUrl: string;
  model: string;
  system: string;
  messages: { role: ChatMessage["role"]; content: string }[];
  maxTokens: number;
  temperature?: number;
}

export interface StreamHandlers {
  onDelta: (text: string) => void;
  onUsage: (usage: AiUsage) => void;
  onDone: () => void;
  onError: (message: string) => void;
}

export interface ActiveStream {
  /** Ask the backend to stop; the transcript keeps whatever already arrived. */
  stop: () => Promise<void>;
}

interface DeltaEvent {
  requestId: string;
  text: string;
}

interface UsageEvent {
  requestId: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
}

interface DoneEvent {
  requestId: string;
}

interface ErrorEvent {
  requestId: string;
  message: string;
}

export function startStream(
  requestId: string,
  payload: ChatPayload,
  handlers: StreamHandlers,
): ActiveStream {
  const unsubscribes: UnlistenFn[] = [];
  let settled = false;

  const settle = () => {
    if (settled) return;
    settled = true;
    for (const unsubscribe of unsubscribes) unsubscribe();
    unsubscribes.length = 0;
  };

  void (async () => {
    try {
      unsubscribes.push(
        await listen<DeltaEvent>("ai://delta", (event) => {
          if (event.payload.requestId !== requestId) return;
          handlers.onDelta(event.payload.text);
        }),
      );
      unsubscribes.push(
        await listen<UsageEvent>("ai://usage", (event) => {
          if (event.payload.requestId !== requestId) return;
          handlers.onUsage({
            inputTokens: event.payload.inputTokens,
            outputTokens: event.payload.outputTokens,
            cachedTokens: event.payload.cachedTokens,
          });
        }),
      );
      unsubscribes.push(
        await listen<DoneEvent>("ai://done", (event) => {
          if (event.payload.requestId !== requestId) return;
          handlers.onDone();
          settle();
        }),
      );
      unsubscribes.push(
        await listen<ErrorEvent>("ai://error", (event) => {
          if (event.payload.requestId !== requestId) return;
          handlers.onError(event.payload.message);
          settle();
        }),
      );

      await invoke("ai_stream", { requestId, payload });
    } catch (error) {
      handlers.onError(errorMessage(error));
      settle();
    }
  })();

  return {
    stop: async () => {
      try {
        await invoke("ai_cancel", { requestId });
      } catch {
        /* the stream may already have finished */
      }
    },
  };
}

/* ------------------------------ credentials ------------------------------ */

/** Credentials never come back to the UI; only their presence is reported. */
export async function hasProviderKey(providerId: string): Promise<boolean> {
  if (!isDesktop) return false;
  try {
    return await invoke<boolean>("ai_secret_status", { providerId });
  } catch {
    return false;
  }
}

export async function saveProviderKey(providerId: string, key: string): Promise<void> {
  await invoke<void>("ai_secret_set", { providerId, key });
}

export async function clearProviderKey(providerId: string): Promise<void> {
  await invoke<void>("ai_secret_clear", { providerId });
}

/** Build the streaming payload from a provider record. */
export function payloadFor(
  provider: AiProviderConfig,
  messages: ChatMessage[],
  system: string,
): ChatPayload {
  const maxTokens = Number.isFinite(provider.maxTokens)
    ? Math.min(32_000, Math.max(64, Math.round(provider.maxTokens)))
    : 2048;
  const temperature = Number.isFinite(provider.temperature)
    ? Math.min(2, Math.max(0, provider.temperature))
    : 0.2;

  return {
    providerId: provider.id,
    kind: provider.kind,
    baseUrl: provider.baseUrl,
    model: provider.model,
    system,
    messages: messages.map((message) => ({ role: message.role, content: message.content })),
    maxTokens,
    temperature,
  };
}
