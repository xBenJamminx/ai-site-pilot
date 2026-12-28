'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, MessageCircle, Sparkles, Volume2, VolumeX, Maximize2, Minimize2, GripVertical, RotateCcw, Download, Bot, Loader2, MoreHorizontal, AlignLeft, Check } from 'lucide-react';
import { useChat } from '../hooks/useChat';
import { useIsomorphicLayoutEffect } from '../hooks/useIsomorphicLayoutEffect';
import { useSpeech } from '../hooks/useSpeech';
import { ChatMessage } from './ChatMessage';
import { ChatInput } from './ChatInput';
import { Suggestions } from './Suggestions';
import { createBuiltInActions, isBuiltInAction } from '../actions';
import type { SitePilotProps, ChatMessage as ChatMessageType, AccentPreset } from '../types';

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

/**
 * SitePilot - AI chat widget that can control and navigate your website
 *
 * @example
 * ```tsx
 * import { SitePilot } from 'ai-site-pilot';
 *
 * <SitePilot
 *   apiEndpoint="/api/chat"
 *   suggestions={[
 *     { text: 'Show me products', icon: '🛍️' },
 *     { text: 'Help me find...', icon: '🔍' },
 *   ]}
 *   onToolCall={(name, args) => {
 *     // Handle tool execution
 *   }}
 * />
 * ```
 */
export function SitePilot({
  apiEndpoint,
  theme = {},
  suggestions = [],
  features = {},
  onToolCall,
  onNavigate,
  generateFallbackMessage,
  defaultOpen = false,
  open,
  onOpenChange,
  persist = false,
  placeholder = 'Type a message...',
  welcomeMessage = "Hi! I'm here to help you navigate and explore. What would you like to know?",
  className = '',
  title = 'AI Assistant',
  subtitle = 'Ready to help',
  avatar,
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

  // Resolve accent color to HSL values
  const resolveAccentHSL = (): { h: number; s: number; l: number } | null => {
    // Priority: accentColor (custom) > accent (preset)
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
    draggable = false,
    clearChat: showClearChat = false,
    summary: showSummary = false,
    exportChat: showExport = false,
  } = features;

  const [ownOpen, setOwnOpen] = useState(defaultOpen);
  const isOpen = open ?? ownOpen;
  const openKey = persist ? `ai-site-pilot:open:${apiEndpoint}` : undefined;
  const setIsOpen = useCallback((next: boolean) => {
    setOwnOpen(next);
    onOpenChange?.(next);
  }, [onOpenChange]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close the ⋯ menu on an outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      // Inside a shadow root e.target is the host element, so look at the real path
      if (menuRef.current && !e.composedPath().includes(menuRef.current)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [portalContainer, setPortalContainer] = useState<Element | DocumentFragment | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const dragConstraintsRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Set up portal container for fullscreen mode (renders outside any transform context)
  useEffect(() => {
    // Inside a shadow root, stay in it: the styles don't reach document.body
    const root = containerRef.current?.getRootNode();
    setPortalContainer(root instanceof ShadowRoot ? root : document.body);
  }, []);

  // Built-in actions, for handlers that turn them on. Only their reserved names
  // are handled here; every other tool goes to onToolCall alone.
  const actionOptionsRef = useRef<{ onNavigate?: (href: string) => void; color?: string }>({});
  actionOptionsRef.current = {
    onNavigate,
    color: accentHSL ? `hsl(${accentHSL.h}, ${accentHSL.s}%, ${accentHSL.l}%)` : undefined,
  };
  const [actions] = useState(() => createBuiltInActions(() => actionOptionsRef.current));

  useEffect(() => {
    void actions.resume();
  }, [actions]);

  const handleToolCall = useCallback(
    async (name: string, args: Record<string, unknown>) => {
      const handled = await onToolCall?.(name, args);
      if (handled === true || !isBuiltInAction(name)) return;
      // Full screen covers the page the visitor is being shown
      setIsFullscreen(false);
      await actions.run(name, args);
    },
    [onToolCall, actions]
  );

  // Initial welcome message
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
    onToolCall: handleToolCall,
    generateFallbackMessage,
    storageKey: persist ? `ai-site-pilot:chat:${apiEndpoint}` : undefined,
    onStreamStart: () => setShowSuggestions(false),
    onStreamEnd: () => actions.finish(),
  });

  // Reopen the panel after a page load if it was open before
  const openRestoredRef = useRef(false);
  useIsomorphicLayoutEffect(() => {
    if (!openKey) return;
    try {
      if (openRestoredRef.current) {
        sessionStorage.setItem(openKey, isOpen ? '1' : '0');
        return;
      }
      openRestoredRef.current = true;
      const saved = sessionStorage.getItem(openKey);
      if (saved && (saved === '1') !== isOpen) setIsOpen(saved === '1');
    } catch {
      // Storage is blocked: start closed on every page
    }
  }, [openKey, isOpen, setIsOpen]);

  // Suggestions are for starting a conversation, not for a restored one
  const hasUserMessage = messages.some((m) => m.role === 'user');
  useEffect(() => {
    if (hasUserMessage) setShowSuggestions(false);
  }, [hasUserMessage]);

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

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen]);

  // Speak assistant messages when TTS is enabled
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

  const hasMenu = tts || showSummary || showExport || showClearChat;

  const handleClearChat = useCallback(() => {
    clearMessages();
    setShowSuggestions(true);
  }, [clearMessages]);

  const handleSummarize = useCallback(() => {
    if (messages.length < 2 || isLoading) return;
    sendMessage('Please provide a brief summary of our conversation so far.');
  }, [messages.length, isLoading, sendMessage]);

  const handleExport = useCallback(() => {
    const markdown = messages
      .map((msg) => {
        const role = msg.role === 'user' ? 'You' : 'Assistant';
        return `## ${role} (${msg.timestamp.toLocaleTimeString()})\n\n${msg.content}\n`;
      })
      .join('\n---\n\n');
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `chat-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [messages]);

  // Position classes
  const positionClasses = {
    'bottom-right': 'pilot-pos-bottom-right',
    'bottom-left': 'pilot-pos-bottom-left',
    'top-right': 'pilot-pos-top-right',
    'top-left': 'pilot-pos-top-left',
  };

  const buttonPositionClasses = {
    'bottom-right': 'pilot-btn-bottom-right',
    'bottom-left': 'pilot-btn-bottom-left',
    'top-right': 'pilot-btn-top-right',
    'top-left': 'pilot-btn-top-left',
  };

  // CSS custom properties for theming
  const cssVars = {
    '--pilot-radius': `${borderRadius}px`,
    // Set HSL components for accent color (this is what the CSS uses)
    ...(accentHSL && {
      '--pilot-accent-h': accentHSL.h,
      '--pilot-accent-s': `${accentHSL.s}%`,
      '--pilot-accent-l': `${accentHSL.l}%`,
    }),
    ...(accentColorDark && { '--pilot-accent-dark': accentColorDark }),
    ...(backgroundColor && { '--pilot-bg': backgroundColor, '--pilot-bg-95': `${backgroundColor}f2` }),
    ...(textColor && { '--pilot-text': textColor }),
    ...(textMutedColor && { '--pilot-text-muted': textMutedColor }),
    ...(borderColor && { '--pilot-border': borderColor }),
    ...(userMessageBg && { '--pilot-user-bg': userMessageBg }),
    ...(assistantMessageBg && { '--pilot-assistant-bg': assistantMessageBg }),
  } as React.CSSProperties;

  // The chat panel content
  const chatPanel = (
    <motion.div
      initial={{ opacity: 0, y: 20, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 20, scale: 0.95 }}
      transition={{ type: 'spring', stiffness: 400, damping: 30 }}
      className={`fixed pilot-panel flex flex-col shadow-2xl z-[200] transition-all duration-300 ${
        isFullscreen ? 'pilot-panel-fullscreen' : `pilot-panel-docked ${positionClasses[position]}`
      }`}
      style={{ borderRadius: `${borderRadius}px`, ...cssVars } as React.CSSProperties}
    >
            {/* Header: logo, name, then the ⋯ menu, expand and close */}
            <div className="pilot-header pilot-border-bottom pilot-header-gradient">
              <div className="pilot-header-id">
                <div className="pilot-avatar pilot-avatar-badge">
                  {avatar ?? <Sparkles className="w-4 h-4 text-white" />}
                  <span className="pilot-avatar-status" aria-hidden="true" />
                </div>
                <div className="pilot-header-title pilot-text" title={subtitle}>
                  {title}
                </div>
              </div>
              <div className="pilot-header-actions">
                {hasMenu && (
                  <div className="pilot-menu-wrap" ref={menuRef}>
                    <button
                      type="button"
                      onClick={() => setMenuOpen((o) => !o)}
                      className={`pilot-icon-button ${menuOpen ? 'pilot-icon-button-on' : ''}`}
                      aria-label="More options"
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                    {menuOpen && (
                      <div className="pilot-menu" role="menu">
                        {tts && (
                          <button
                            type="button"
                            role="menuitemcheckbox"
                            aria-checked={ttsEnabled}
                            className="pilot-menu-item"
                            onClick={() => { setTtsEnabled(!ttsEnabled); setMenuOpen(false); }}
                          >
                            {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                            <span>Read answers aloud</span>
                            {ttsEnabled && <Check className="w-4 h-4 pilot-menu-check" />}
                          </button>
                        )}
                        {showSummary && (
                          <button
                            type="button"
                            role="menuitem"
                            className="pilot-menu-item"
                            disabled={isLoading || messages.length < 2}
                            onClick={() => { setMenuOpen(false); handleSummarize(); }}
                          >
                            <AlignLeft className="w-4 h-4" />
                            <span>Summarize chat</span>
                          </button>
                        )}
                        {showExport && (
                          <button
                            type="button"
                            role="menuitem"
                            className="pilot-menu-item"
                            disabled={messages.length < 2}
                            onClick={() => { setMenuOpen(false); handleExport(); }}
                          >
                            <Download className="w-4 h-4" />
                            <span>Download chat</span>
                          </button>
                        )}
                        {showClearChat && (
                          <>
                            {(tts || showSummary || showExport) && <div className="pilot-menu-sep" />}
                            <button
                              type="button"
                              role="menuitem"
                              className="pilot-menu-item"
                              onClick={() => { setMenuOpen(false); handleClearChat(); }}
                            >
                              <RotateCcw className="w-4 h-4" />
                              <span>Start over</span>
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {fullscreen && (
                  <button
                    type="button"
                    onClick={() => setIsFullscreen(!isFullscreen)}
                    className="pilot-icon-button"
                    aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
                    title={isFullscreen ? 'Exit full screen' : 'Full screen'}
                  >
                    {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="pilot-icon-button"
                  aria-label="Close chat"
                  title="Close"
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
                  onNavigate={onNavigate}
                  isFullscreen={isFullscreen}
                />
              ))}

              {/* Loading indicator */}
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

              {/* Suggestions */}
              {showSuggestionsFeature && suggestions.length > 0 && (
                <Suggestions
                  suggestions={suggestions}
                  onSelect={handleSuggestionSelect}
                  isVisible={showSuggestions && !isLoading}
                  isFullscreen={isFullscreen}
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

  // Wrap panel in draggable container if draggable feature is enabled
  const renderPanel = () => {
    if (!isOpen) return null;

    // Draggable wrapper
    if (draggable && !isFullscreen) {
      return (
        <motion.div
          drag
          dragConstraints={dragConstraintsRef}
          dragElastic={0.05}
          dragMomentum={false}
          onDragStart={() => setIsDragging(true)}
          onDragEnd={() => setIsDragging(false)}
          className={`fixed ${buttonPositionClasses[position]} z-[200] ${isDragging ? 'cursor-grabbing' : ''}`}
          style={{ touchAction: 'none' }}
        >
          {/* Drag handle indicator */}
          <div
            className={`absolute -left-8 top-1/2 -translate-y-1/2 p-1.5 rounded-lg bg-white/10 backdrop-blur border border-white/20 cursor-grab active:cursor-grabbing transition-opacity ${
              isDragging ? 'opacity-100' : 'opacity-0 hover:opacity-100'
            }`}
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
    <div ref={containerRef} className={`pilot-container ${className}`} style={cssVars}>
      {/* Drag constraints for draggable mode */}
      {draggable && (
        <div ref={dragConstraintsRef} className="fixed top-0 left-0 -bottom-4 -right-4 pointer-events-none z-40" />
      )}

      {/* Chat Panel. Full screen renders through a portal so no ancestor transform can
          trap it; the portal sits outside AnimatePresence, which drops portal children. */}
      {isFullscreen && portalContainer ? (
        isOpen && createPortal(
          <div className="pilot-container" style={cssVars}>
            {chatPanel}
          </div>,
          portalContainer
        )
      ) : (
        <AnimatePresence>
          {renderPanel()}
        </AnimatePresence>
      )}

      {/* Toggle Button */}
      {!isOpen && (
        <motion.button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Open chat"
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          className={`fixed ${buttonPositionClasses[position]} flex items-center gap-2 pilot-toggle-button px-5 py-3.5 rounded-2xl font-medium shadow-xl transition-shadow z-[200]`}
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
