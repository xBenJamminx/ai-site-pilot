'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, MessageCircle, Sparkles, Volume2, VolumeX, Minus, GripVertical, RotateCcw, Square, Download, Loader2, Bot } from 'lucide-react';
import { useChat } from '../hooks/useChat';
import { useSpeech } from '../hooks/useSpeech';
import { ChatMessage } from './ChatMessage';
import { ChatInput } from './ChatInput';
import { Suggestions } from './Suggestions';
import type { SitePilotProps, ChatMessage as ChatMessageType, AccentPreset, PanelSize } from '../types';

// Accent color presets (HSL values)
const ACCENT_PRESETS: Record<AccentPreset, { h: number; s: number; l: number }> = {
  amber: { h: 38, s: 92, l: 50 },
  pink: { h: 330, s: 100, l: 71 },
  blue: { h: 210, s: 100, l: 50 },
  green: { h: 142, s: 71, l: 45 },
  purple: { h: 270, s: 100, l: 60 },
  red: { h: 0, s: 84, l: 60 },
  cyan: { h: 180, s: 100, l: 45 },
  orange: { h: 25, s: 95, l: 53 },
};

// Panel size classes for CSS-based sizing (like Five Points)
const SIZE_CLASSES: Record<PanelSize, string> = {
  normal: 'pilot-size-normal',
  expanded: 'pilot-size-expanded',
  fullscreen: 'pilot-size-fullscreen',
};
// Convert hex color to HSL
function hexToHSL(hex: string): { h: number; s: number; l: number } | null {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!result) return null;

  let r = parseInt(result[1], 16) / 255;
  let g = parseInt(result[2], 16) / 255;
  let b = parseInt(result[3], 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

    switch (max) {
      case r:
        h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
        break;
      case g:
        h = ((b - r) / d + 2) / 6;
        break;
      case b:
        h = ((r - g) / d + 4) / 6;
        break;
    }
  }

  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

export function SitePilot({
  apiEndpoint,
  theme = {},
  suggestions = [],
  features = {},
  onToolCall,
  generateFallbackMessage,
  defaultOpen = false,
  placeholder = 'Type a message...',
  welcomeMessage = "Hi! I'm here to help you navigate and explore. What would you like to know?",
  className = '',
  title = 'AI Assistant',
  subtitle = 'Ready to help',
}: SitePilotProps) {
  const {
    position = 'bottom-right',
    borderRadius = 24,
    accent,
    accentColor,
    accentColorDark,
    backgroundColor,
    textColor,
    textMutedColor,
    borderColor,
    userMessageBg,
    assistantMessageBg,
  } = theme;

  const resolveAccentHSL = (): { h: number; s: number; l: number } | null => {
    if (accentColor) {
      return hexToHSL(accentColor);
    }
    if (accent && ACCENT_PRESETS[accent]) {
      return ACCENT_PRESETS[accent];
    }
    return null;
  };

  const accentHSL = resolveAccentHSL();

  const {
    speech = true,
    tts = true,
    fullscreen = true,
    suggestions: showSuggestionsFeature = true,
    minimize: showMinimize = false,
    draggable = false,
    clearChat: showClearChat = false,
    summary: showSummary = false,
    exportChat: showExport = false,
  } = features;

  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [panelSize, setPanelSize] = useState<PanelSize>('normal');
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const dragConstraintsRef = useRef<HTMLDivElement>(null);
  const initialMessages: ChatMessageType[] = welcomeMessage
    ? [
        {
          id: 'init',
          role: 'assistant',
          content: welcomeMessage,
          timestamp: new Date(),
        },
      ]
    : [];

  const {
    messages,
    input,
    setInput,
    isLoading,
    streamingMessageId,
    sendMessage,
    clearMessages,
  } = useChat({
    apiEndpoint,
    initialMessages,
    onToolCall,
    generateFallbackMessage,
    onStreamStart: () => setShowSuggestions(false),
  });

  const {
    isSupported: speechSupported,
    isListening,
    toggleListening,
    speak,
    ttsEnabled,
    setTtsEnabled,
  } = useSpeech({
    onResult: (transcript, isFinal) => {
      setInput(transcript);
      if (isFinal) {
        // Could auto-submit here if desired
      }
    },
  });

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen]);

  useEffect(() => {
    if (!ttsEnabled) return;

    const lastMessage = messages[messages.length - 1];
    if (
      lastMessage?.role === 'assistant' &&
      lastMessage.id !== streamingMessageId &&
      lastMessage.content
    ) {
      speak(lastMessage.content);
    }
  }, [messages, streamingMessageId, ttsEnabled, speak]);

  const handleSuggestionSelect = useCallback(
    (text: string) => {
      sendMessage(text);
    },
    [sendMessage]
  );

  const handleSubmit = useCallback(() => {
    sendMessage();
  }, [sendMessage]);

  const handleClearChat = useCallback(() => {
    clearMessages();
    setShowSuggestions(true);
  }, [clearMessages]);

  const handleSummarize = useCallback(async () => {
    if (messages.length < 2 || isSummarizing) return;
    setIsSummarizing(true);
    sendMessage('Please provide a brief summary of our conversation so far.');
    setIsSummarizing(false);
  }, [messages.length, isSummarizing, sendMessage]);
  const handleExport = useCallback(() => {
    const markdown = messages.map(msg => {
      const role = msg.role === 'user' ? 'You' : 'Assistant';
      const time = msg.timestamp.toLocaleTimeString();
      return '## ' + role + ' (' + time + ')\n\n' + msg.content + '\n';
    }).join('\n---\n\n');

    const blob = new Blob([markdown], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'chat-' + new Date().toISOString().slice(0, 10) + '.md';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [messages]);

  const buttonPositionClasses = {
    'bottom-right': 'bottom-4 right-4',
    'bottom-left': 'bottom-4 left-4',
    'top-right': 'top-4 right-4',
    'top-left': 'top-4 left-4',
  };

  const cssVars = {
    '--pilot-radius': borderRadius + 'px',
    ...(accentHSL && {
      '--pilot-accent-h': accentHSL.h,
      '--pilot-accent-s': accentHSL.s + '%',
      '--pilot-accent-l': accentHSL.l + '%',
    }),
    ...(accentColorDark && { '--pilot-accent-dark': accentColorDark }),
    ...(backgroundColor && { '--pilot-bg': backgroundColor, '--pilot-bg-95': backgroundColor + 'f2' }),
    ...(textColor && { '--pilot-text': textColor }),
    ...(textMutedColor && { '--pilot-text-muted': textMutedColor }),
    ...(borderColor && { '--pilot-border': borderColor }),
    ...(userMessageBg && { '--pilot-user-bg': userMessageBg }),
    ...(assistantMessageBg && { '--pilot-assistant-bg': assistantMessageBg }),
  } as React.CSSProperties;
  const chatPanel = (
    <motion.div
      initial={{ opacity: 0, y: 20, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 20, scale: 0.95 }}
      transition={{ type: 'spring', stiffness: 400, damping: 30 }}
      className={'fixed pilot-panel flex flex-col shadow-2xl z-[200] transition-all duration-300 ' + SIZE_CLASSES[panelSize]}
      style={{ borderRadius: panelSize === 'fullscreen' ? undefined : borderRadius + 'px', ...cssVars } as React.CSSProperties}
    >
      {/* Header */}
      <div className="px-5 py-4 pilot-border-bottom pilot-header-gradient flex justify-between items-center">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 pilot-avatar rounded-xl flex items-center justify-center shadow-lg">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="font-semibold pilot-text text-sm">{title}</div>
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 pilot-status-dot rounded-full animate-pulse" />
              <span className="text-[10px] pilot-text-muted">{subtitle}</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {fullscreen && (
            <div className="pilot-size-toggle mr-1">
              <button
                onClick={() => setPanelSize('normal')}
                className={panelSize === 'normal' ? 'pilot-size-active' : 'pilot-size-inactive'}
                title="Normal size"
              >
                <Square className="w-3 h-3" />
              </button>
              <button
                onClick={() => setPanelSize('expanded')}
                className={panelSize === 'expanded' ? 'pilot-size-active' : 'pilot-size-inactive'}
                title="Expanded"
              >
                <Square className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setPanelSize('fullscreen')}
                className={panelSize === 'fullscreen' ? 'pilot-size-active' : 'pilot-size-inactive'}
                title="Fullscreen"
              >
                <Square className="w-4 h-4" />
              </button>
            </div>
          )}          {tts && (
            <button
              onClick={() => setTtsEnabled(!ttsEnabled)}
              className={'pilot-action-button ' + (ttsEnabled ? 'pilot-action-button-active' : '')}
              title={ttsEnabled ? 'Disable voice' : 'Enable voice'}
            >
              {ttsEnabled ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
            </button>
          )}
          {showSummary && messages.length >= 2 && (
            <button
              onClick={handleSummarize}
              className={'pilot-action-button ' + (isSummarizing ? 'pilot-action-button-active' : '')}
              title="Summarize conversation"
              disabled={isSummarizing}
            >
              <Sparkles className="w-4 h-4" />
            </button>
          )}
          {showExport && messages.length > 1 && (
            <button
              onClick={handleExport}
              className="pilot-action-button"
              title="Export conversation"
            >
              <Download className="w-4 h-4" />
            </button>
          )}
          {showClearChat && (
            <button
              onClick={handleClearChat}
              className="pilot-action-button"
              title="Clear chat"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
          {showMinimize && (
            <button
              onClick={() => setIsOpen(false)}
              className="pilot-action-button"
              title="Minimize"
            >
              <Minus className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={() => setIsOpen(false)}
            className="pilot-action-button"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-thin scrollbar-thumb-white/10 scrollbar-track-transparent">
        {messages.map((msg) => (
          <ChatMessage
            key={msg.id}
            message={msg}
            isStreaming={streamingMessageId === msg.id}
            isFullscreen={panelSize === 'fullscreen'}
          />
        ))}

        {/* Loading indicator - Thinking with spinner */}
        {isLoading && !streamingMessageId && (
          <div className="flex gap-3">
            <div className="w-7 h-7 rounded-full pilot-bot-avatar flex items-center justify-center flex-shrink-0">
              <Bot className="w-3.5 h-3.5 pilot-text-muted" />
            </div>
            <div className="pilot-thinking rounded-xl rounded-tl-sm px-3 py-2">
              <div className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin pilot-accent-text" />
                <span className="text-sm pilot-text-muted">Thinking...</span>
              </div>
            </div>
          </div>
        )}

        {showSuggestionsFeature && suggestions.length > 0 && (
          <Suggestions
            suggestions={suggestions}
            onSelect={handleSuggestionSelect}
            isVisible={showSuggestions && !isLoading}
            isFullscreen={panelSize === 'fullscreen'}
          />
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input Area */}
      <ChatInput
        value={input}
        onChange={setInput}
        onSubmit={handleSubmit}
        disabled={isLoading}
        placeholder={placeholder}
        isListening={isListening}
        onToggleListening={toggleListening}
        showMic={speech && speechSupported}
      />
    </motion.div>
  );
  const renderPanel = () => {
    if (!isOpen) return null;

    if (draggable && panelSize !== 'fullscreen') {
      return (
        <motion.div
          drag
          dragConstraints={dragConstraintsRef}
          dragElastic={0.05}
          dragMomentum={false}
          onDragStart={() => setIsDragging(true)}
          onDragEnd={() => setIsDragging(false)}
          className={'fixed ' + buttonPositionClasses[position] + ' z-[200] ' + (isDragging ? 'cursor-grabbing' : '')}
          style={{ touchAction: 'none' }}
        >
          <div
            className={'absolute -left-8 top-1/2 -translate-y-1/2 p-1.5 rounded-lg bg-white/10 backdrop-blur border border-white/20 cursor-grab active:cursor-grabbing transition-opacity ' +
              (isDragging ? 'opacity-100' : 'opacity-0 hover:opacity-100')
            }
          >
            <GripVertical className="w-4 h-4 text-white/60" />
          </div>
          {chatPanel}
        </motion.div>
      );
    }

    return chatPanel;
  };

  return (
    <div className={'pilot-container ' + className} style={cssVars}>
      {draggable && (
        <div ref={dragConstraintsRef} className="fixed top-0 left-0 -bottom-4 -right-4 pointer-events-none z-40" />
      )}

      <AnimatePresence>
        {renderPanel()}
      </AnimatePresence>

      {!isOpen && (
        <motion.button
          onClick={() => setIsOpen(true)}
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          className={'fixed ' + buttonPositionClasses[position] + ' flex items-center gap-2 pilot-toggle-button px-5 py-3.5 rounded-2xl font-medium shadow-xl transition-shadow z-[200]'}
        >
          <MessageCircle className="w-5 h-5" />
          <span className="text-sm hidden sm:inline">Ask AI</span>
          <span className="w-2 h-2 bg-white/80 rounded-full animate-pulse" />
        </motion.button>
      )}
    </div>
  );
}

export default SitePilot;