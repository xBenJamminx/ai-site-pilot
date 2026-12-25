'use client';

import React, { useCallback, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import type { ChatMessage as ChatMessageType } from '../types';

export interface ChatMessageProps {
  message: ChatMessageType;
  isStreaming?: boolean;
  isFullscreen?: boolean;
  /** Show a copy button on hover */
  showCopyButton?: boolean;
  /** Handles clicks on links to paths on this site */
  onNavigate?: (href: string) => void;
}

export function ChatMessage({ message, isStreaming, isFullscreen, showCopyButton = true, onNavigate }: ChatMessageProps) {
  const isUser = message.role === 'user';
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  }, [message.content]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`group flex ${isUser ? 'justify-end' : 'justify-start'}`}
    >
      <div
        className={`relative px-4 py-3 rounded-2xl text-sm leading-relaxed ${
          isFullscreen ? 'max-w-[70%]' : 'max-w-[85%]'
        } ${
          isUser
            ? 'pilot-message-user rounded-br-md'
            : 'pilot-message-assistant rounded-bl-md'
        }`}
      >
        {isUser ? (
          message.content
        ) : (
          <div className="pilot-prose">
            <ReactMarkdown
              components={{
                a: ({ href = '', children }) => {
                  const internal = href.startsWith('/') && !href.startsWith('//');
                  return (
                    <a
                      href={href}
                      className={internal ? 'pilot-link-internal' : undefined}
                      {...(!internal && { target: '_blank', rel: 'noopener noreferrer' })}
                      onClick={(e) => {
                        if (!internal || !onNavigate || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                        e.preventDefault();
                        onNavigate(href);
                      }}
                    >
                      {children}
                    </a>
                  );
                },
              }}
            >
              {message.content}
            </ReactMarkdown>
            {isStreaming && (
              <span className="inline-block w-2 h-4 pilot-cursor ml-0.5 animate-pulse" />
            )}
          </div>
        )}
        {showCopyButton && !isStreaming && message.content && (
          <button
            onClick={handleCopy}
            className="pilot-copy-button absolute -bottom-1 right-2 p-1 rounded transition-all"
            title={copied ? 'Copied!' : 'Copy message'}
          >
            {copied ? (
              <Check className="w-3 h-3 text-green-400" />
            ) : (
              <Copy className="w-3 h-3 pilot-text-muted" />
            )}
          </button>
        )}
      </div>
    </motion.div>
  );
}
