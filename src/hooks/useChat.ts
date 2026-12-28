'use client';

import { useState, useCallback, useRef } from 'react';
import type { ChatMessage, ToolCallResult, ToolExecution } from '../types';
import { useIsomorphicLayoutEffect } from './useIsomorphicLayoutEffect';
import { describeBuiltInAction } from '../actions/definitions';
import { parseSSEStream } from '../api/streaming';

/**
 * Generate a smart default fallback message based on tool names and args
 * Converts tool names like "navigate_to_section" to "Navigated to [section]"
 */
function generateSmartFallback(toolCalls: ToolExecution[]): string {
  if (toolCalls.length === 0) return '';

  const messages = toolCalls.map(({ name, args }) => {
    const builtIn = describeBuiltInAction(name, args);
    if (builtIn) return builtIn;

    // Convert snake_case to readable format
    const readableName = name
      .replace(/_/g, ' ')
      .replace(/\b\w/g, c => c.toUpperCase());

    // Extract the primary argument value for context
    const argValues = Object.values(args);
    const primaryArg = argValues[0];

    if (primaryArg && typeof primaryArg === 'string') {
      // Format common patterns
      if (name.includes('navigate') || name.includes('scroll')) {
        return `Navigated to **${primaryArg}**`;
      }
      if (name.includes('filter')) {
        return `Filtered by **${primaryArg}**`;
      }
      if (name.includes('show') || name.includes('open') || name.includes('display')) {
        return `Showing **${primaryArg}**`;
      }
      if (name.includes('search')) {
        return `Searched for **${primaryArg}**`;
      }
      if (name.includes('select') || name.includes('highlight')) {
        return `Selected **${primaryArg}**`;
      }
      // Generic with context
      return `${readableName}: **${primaryArg}**`;
    }

    // No args or non-string arg
    return readableName;
  });

  return messages.join('. ') + '.';
}

export interface UseChatOptions {
  /** API endpoint for chat */
  apiEndpoint: string;
  /** Initial messages */
  initialMessages?: ChatMessage[];
  /** Callback when a tool is called */
  onToolCall?: (toolName: string, args: Record<string, unknown>) => ToolCallResult | Promise<ToolCallResult>;
  /** Callback when streaming starts */
  onStreamStart?: () => void;
  /** Callback when streaming ends */
  onStreamEnd?: () => void;
  /** Generate a fallback message when AI uses tools but provides no text.
   * If not provided, uses a generic fallback message. */
  generateFallbackMessage?: (toolCalls: ToolExecution[]) => string;
  /** Keep the conversation in sessionStorage under this key, so it survives a page load */
  storageKey?: string;
}

/** Messages kept in the browser tab when the conversation is stored */
const MAX_STORED_MESSAGES = 40;

function loadMessages(key: string): ChatMessage[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(key) || '[]');
    if (!Array.isArray(saved)) return [];
    return (saved as ChatMessage[])
      // An answer that was cut off before its first word has nothing to show
      .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content)
      .map((m) => ({ ...m, timestamp: new Date(m.timestamp) }));
  } catch {
    return [];
  }
}

function saveMessages(key: string, messages: ChatMessage[]) {
  try {
    sessionStorage.setItem(key, JSON.stringify(messages.slice(-MAX_STORED_MESSAGES)));
  } catch {
    // Storage is full or blocked: the chat still works on this page
  }
}

export interface UseChatReturn {
  /** All messages in the conversation */
  messages: ChatMessage[];
  /** Current input value */
  input: string;
  /** Set the input value */
  setInput: (value: string) => void;
  /** Whether the assistant is currently responding */
  isLoading: boolean;
  /** ID of the currently streaming message */
  streamingMessageId: string | null;
  /** Send a message */
  sendMessage: (content?: string) => Promise<void>;
  /** Clear all messages */
  clearMessages: () => void;
  /** Add a message manually */
  addMessage: (message: Omit<ChatMessage, 'id' | 'timestamp'>) => void;
}

/**
 * Hook for managing chat state and streaming
 */
export function useChat(options: UseChatOptions): UseChatReturn {
  const { apiEndpoint, initialMessages = [], onToolCall, onStreamStart, onStreamEnd, generateFallbackMessage, storageKey } = options;

  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);

  // Restore after mounting rather than in the initial state, so the first
  // render matches what a server rendered. Layout effects run as the screen
  // changes, so nothing is lost when the page goes away right after.
  const restoredRef = useRef(false);
  useIsomorphicLayoutEffect(() => {
    if (!storageKey || restoredRef.current) return;
    restoredRef.current = true;
    const saved = loadMessages(storageKey);
    if (saved.length > 0) setMessages(saved);
  }, [storageKey]);

  const firstSaveRef = useRef(true);
  useIsomorphicLayoutEffect(() => {
    if (!storageKey) return;
    // The first run still holds the greeting, not the restored conversation
    if (firstSaveRef.current) {
      firstSaveRef.current = false;
      return;
    }
    saveMessages(storageKey, messages);
  }, [storageKey, messages]);

  const addMessage = useCallback((message: Omit<ChatMessage, 'id' | 'timestamp'>) => {
    const newMessage: ChatMessage = {
      ...message,
      id: Date.now().toString(),
      timestamp: new Date(),
    };
    setMessages((prev) => [...prev, newMessage]);
    return newMessage;
  }, []);

  const clearMessages = useCallback(() => {
    setMessages(initialMessages);
  }, [initialMessages]);

  const sendMessage = useCallback(
    async (content?: string) => {
      const messageContent = content || input;
      if (!messageContent.trim() || isLoading) return;

      // Cancel any ongoing request
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      abortControllerRef.current = new AbortController();

      // Add user message
      const userMessage: ChatMessage = {
        id: Date.now().toString(),
        role: 'user',
        content: messageContent,
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, userMessage]);
      setInput('');
      setIsLoading(true);
      onStreamStart?.();

      // Add placeholder for assistant message
      const assistantMessageId = (Date.now() + 1).toString();
      const assistantMessage: ChatMessage = {
        id: assistantMessageId,
        role: 'assistant',
        content: '',
        timestamp: new Date(),
        toolCalls: [],
      };
      setMessages((prev) => [...prev, assistantMessage]);
      setStreamingMessageId(assistantMessageId);

      let fullText = '';
      const toolCalls: ToolExecution[] = [];

      try {
        // Prepare messages for API (convert to format expected by API)
        const apiMessages = messages.concat(userMessage).map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const response = await fetch(apiEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: apiMessages }),
          signal: abortControllerRef.current.signal,
        });

        if (!response.ok) {
          throw new Error('Failed to get response');
        }

        const reader = response.body?.getReader();
        if (!reader) throw new Error('No reader available');

        // parseSSEStream buffers partial lines, so an event split across two
        // network chunks is not lost. Errors from the server reach the catch below.
        for await (const data of parseSSEStream(reader)) {
          if (data.type === 'text') {
            fullText += data.content;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMessageId ? { ...m, content: fullText } : m
              )
            );
          } else if (data.type === 'tool') {
            const toolCall = { name: data.name, args: data.args };
            toolCalls.push(toolCall);

            // Execute tool call callback
            if (onToolCall) {
              try {
                await onToolCall(data.name, data.args);
              } catch (e) {
                console.error('Tool execution error:', e);
              }
            }
          } else if (data.type === 'done') {
            // Update message with tool calls
            if (toolCalls.length > 0) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessageId ? { ...m, toolCalls } : m
                )
              );
            }

            // If no text, generate contextual fallback based on tools used
            if (!fullText && toolCalls.length > 0) {
              // Use custom fallback if provided, otherwise use smart default
              const fallbackMessage = generateFallbackMessage
                ? generateFallbackMessage(toolCalls)
                : generateSmartFallback(toolCalls);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessageId
                    ? { ...m, content: fallbackMessage }
                    : m
                )
              );
            } else if (!fullText && toolCalls.length === 0) {
              // No text AND no tools - this is an error state
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessageId
                    ? { ...m, content: 'No response received. Please try again.' }
                    : m
                )
              );
            }
          } else if (data.type === 'error') {
            throw new Error(data.message);
          }
        }
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
          // Request was cancelled, ignore
          return;
        }

        console.error('Chat error:', error);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMessageId
              ? { ...m, content: 'Sorry, I encountered an error. Please try again.' }
              : m
          )
        );
      } finally {
        setIsLoading(false);
        setStreamingMessageId(null);
        onStreamEnd?.();
      }
    },
    [apiEndpoint, input, isLoading, messages, onToolCall, onStreamStart, onStreamEnd, generateFallbackMessage]
  );

  return {
    messages,
    input,
    setInput,
    isLoading,
    streamingMessageId,
    sendMessage,
    clearMessages,
    addMessage,
  };
}
