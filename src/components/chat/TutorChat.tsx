import React, { useState, useRef, useEffect, useCallback } from 'react';
import { GradeLevel, SubjectId, ChatMessage, RobotState } from '../../types';
import { SUBJECTS } from '../../lib/curriculum';
import { evaluateStudentInput } from '../../lib/safety';
import { playSound } from '../../lib/sound';
import {
  Send,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  RotateCcw,
  AlertCircle,
  Square,
  Radio,
  RefreshCw
} from 'lucide-react';

interface TutorChatProps {
  grade: GradeLevel;
  subject: SubjectId;
  onSubjectChange: (subject: SubjectId) => void;
  robotState: RobotState;
  setRobotState: (state: RobotState) => void;
  isListening: boolean;
  isSpeaking: boolean;
  voiceTranscript: string;
  finalVoiceTrigger?: { id: number; text: string } | null;
  onSpeakText: (text: string) => void;
  onStopSpeaking: () => void;
  voiceError: string | null;
  onStartListening: () => void;
  onStopListening: () => void;
  soundEnabled: boolean;
  autoSpeakDefault?: boolean;
  pendingPrompt?: string | null;
  onPendingPromptConsumed?: () => void;
  onChildMessageSent?: (text: string, subject: SubjectId, grade: GradeLevel) => void;
  onRobotMessageComplete?: (text: string, subject: SubjectId, grade: GradeLevel) => void;
}

function getInitialMessagesForGrade(grade: GradeLevel): ChatMessage[] {
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem(`athenyx_chat_g${grade}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
  }
  return [
    {
      id: `welcome-msg-g${grade}`,
      sender: 'robot',
      text: `Hello, Explorer! I'm Athenyx, your Grade ${grade} AI learning companion. Ask me any question aloud or by typing below—I'll answer right away!`,
      timestamp: Date.now(),
      grade,
      suggestedPrompts: [
        'Why is the sky blue?',
        'Teach me a fun multiplication trick',
        'What is a noun in English?',
        'How do plants drink water?'
      ]
    }
  ];
}

// Safely render **bold** inline segments without raw asterisks or raw HTML injection
function renderFormattedText(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const TutorChat: React.FC<TutorChatProps> = ({
  grade,
  subject,
  onSubjectChange,
  setRobotState,
  isListening,
  isSpeaking,
  voiceTranscript,
  finalVoiceTrigger,
  onSpeakText,
  onStopSpeaking,
  voiceError,
  onStartListening,
  onStopListening,
  soundEnabled,
  autoSpeakDefault = true,
  pendingPrompt,
  onPendingPromptConsumed,
  onChildMessageSent,
  onRobotMessageComplete,
}) => {
  const [autoSpeakEnabled, setAutoSpeakEnabled] = useState(autoSpeakDefault);
  const [activeSpeakingMsgId, setActiveSpeakingMsgId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(() => getInitialMessagesForGrade(grade));
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inFlightRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const loadedGradeRef = useRef<GradeLevel>(grade);
  const lastVoiceTriggerIdRef = useRef<number>(0);

  // Sync grade changes cleanly without clobbering the new grade's localStorage
  useEffect(() => {
    if (loadedGradeRef.current !== grade) {
      loadedGradeRef.current = grade;
      setMessages(getInitialMessagesForGrade(grade));
      setErrorMessage(null);
      setLastFailedQuestion(null);
    }
  }, [grade]);

  // Persist messages only for the currently loaded grade
  useEffect(() => {
    if (typeof window !== 'undefined' && messages.length > 0 && loadedGradeRef.current === grade) {
      try {
        localStorage.setItem(`athenyx_chat_g${grade}`, JSON.stringify(messages.slice(-30)));
      } catch {
        // ignore
      }
    }
  }, [messages, grade]);

  // Show live interim speech recognition text in the input field
  useEffect(() => {
    if (voiceTranscript) {
      setInputText(voiceTranscript);
    }
  }, [voiceTranscript]);

  useEffect(() => {
    if (!isSpeaking) {
      setActiveSpeakingMsgId(null);
    }
  }, [isSpeaking]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading]);

  // Cleanup any open stream on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handlePlayMessageAudio = (msgId: string, text: string) => {
    if (activeSpeakingMsgId === msgId && isSpeaking) {
      onStopSpeaking();
      setActiveSpeakingMsgId(null);
    } else {
      setActiveSpeakingMsgId(msgId);
      onSpeakText(text);
    }
  };

  const handleSendMessage = useCallback(async (textToSend?: string) => {
    const text = (textToSend ?? inputText).trim();
    if (!text || inFlightRef.current) return;

    inFlightRef.current = true;
    setLastFailedQuestion(null);
    setErrorMessage(null);

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    }

    const safety = evaluateStudentInput(text);
    if (!safety.isSafe) {
      if (soundEnabled) playSound.encourage();
      setRobotState('encouraging');
      const warningMsg: ChatMessage = {
        id: `warn-${Date.now()}`,
        sender: 'robot',
        text: safety.reason || "Let's explore exciting and safe educational topics together!",
        timestamp: Date.now(),
        grade,
        suggestedPrompts: [
          'How does a caterpillar become a butterfly?',
          'What is gravity in space?',
          'Can we solve a fun math riddle?'
        ]
      };
      setMessages((prev) => [...prev, warningMsg]);
      setInputText('');
      if (autoSpeakEnabled) {
        setActiveSpeakingMsgId(warningMsg.id);
        onSpeakText(warningMsg.text);
      }
      setTimeout(() => setRobotState('idle'), 3000);
      inFlightRef.current = false;
      return;
    }

    const lastExistingMsg = messages[messages.length - 1];
    const isRetryingSameChildMsg =
      lastExistingMsg?.sender === 'child' && lastExistingMsg.text === text;

    const priorMessages = isRetryingSameChildMsg ? messages.slice(0, -1) : messages;
    const historySnapshot = priorMessages
      .filter(
        (m) =>
          !m.id.startsWith('welcome-msg') &&
          !m.id.startsWith('reset-') &&
          !m.id.startsWith('warn-') &&
          !m.id.startsWith('err-') &&
          !m.id.startsWith('robot-fb-')
      )
      .slice(-8)
      .map((m) => ({
        role: m.sender === 'child' ? 'user' : 'model',
        text: m.text,
      }));

    const robotMsgId = `robot-${Date.now()}`;

    if (!isRetryingSameChildMsg) {
      const childMsg: ChatMessage = {
        id: `child-${Date.now()}`,
        sender: 'child',
        text,
        timestamp: Date.now(),
        grade,
        subject,
      };
      setMessages((prev) => [...prev, childMsg]);
      onChildMessageSent?.(text, subject, grade);
    }
    setInputText('');
    setIsLoading(true);
    setRobotState('thinking');

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const timeoutId = setTimeout(() => controller.abort(), 45000);

    try {
      const response = await fetch('/api/tutor', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
        body: JSON.stringify({
          message: text,
          grade,
          subject,
          stream: true,
          conversationHistory: historySnapshot,
        }),
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        let serverErr = `Server returned error ${response.status}.`;
        try {
          const errJson = await response.json();
          if (errJson?.error && typeof errJson.error === 'string') {
            serverErr = errJson.error;
          }
        } catch {
          // ignore non-JSON error body
        }
        throw new Error(serverErr);
      }

      const contentType = response.headers.get('content-type') || '';

      if (contentType.includes('text/event-stream') && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulatedText = '';
        let streamError: string | null = null;
        let finalFollowUps: string[] = [
          'Give me a real-life example',
          'Explain it even simpler!',
          'Quiz me on this!'
        ];
        let createdBubble = false;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split('\n\n');
          buffer = events.pop() || '';

          for (const rawEvent of events) {
            const line = rawEvent
              .split('\n')
              .find((l) => l.startsWith('data: '));
            if (!line) continue;

            let payload: any;
            try {
              payload = JSON.parse(line.slice(6));
            } catch {
              continue;
            }

            if (payload.error) {
              streamError = typeof payload.error === 'string'
                ? payload.error
                : 'The AI tutor could not answer right now.';
              break;
            }

            if (payload.delta) {
              accumulatedText += payload.delta;

              if (!createdBubble) {
                createdBubble = true;
                setIsLoading(false);
                setStreamingMsgId(robotMsgId);
                setRobotState('speaking');
                const initialBubble: ChatMessage = {
                  id: robotMsgId,
                  sender: 'robot',
                  text: accumulatedText,
                  timestamp: Date.now(),
                  grade,
                  subject,
                };
                setMessages((prev) => [...prev, initialBubble]);
              } else {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === robotMsgId ? { ...m, text: accumulatedText } : m
                  )
                );
              }
            }

            if (payload.done && Array.isArray(payload.suggestedFollowUps)) {
              finalFollowUps = payload.suggestedFollowUps;
            }
          }

          if (streamError) break;
        }

        if (streamError) {
          if (createdBubble) {
            setMessages((prev) => prev.filter((m) => m.id !== robotMsgId));
          }
          throw new Error(streamError);
        }

        const finalReply = accumulatedText.trim();
        if (!finalReply) {
          if (createdBubble) {
            setMessages((prev) => prev.filter((m) => m.id !== robotMsgId));
          }
          throw new Error('The AI tutor returned an empty response. Please try again.');
        }

        if (!createdBubble) {
          setMessages((prev) => [
            ...prev,
            {
              id: robotMsgId,
              sender: 'robot',
              text: finalReply,
              timestamp: Date.now(),
              grade,
              subject,
              suggestedPrompts: finalFollowUps,
            },
          ]);
        } else {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === robotMsgId
                ? { ...m, text: finalReply, suggestedPrompts: finalFollowUps }
                : m
            )
          );
        }

        setStreamingMsgId(null);
        onRobotMessageComplete?.(finalReply, subject, grade);
        if (soundEnabled) playSound.robotChirp();
        if (autoSpeakEnabled) {
          setActiveSpeakingMsgId(robotMsgId);
          onSpeakText(finalReply);
        } else {
          setRobotState('happy');
          setTimeout(() => setRobotState('idle'), 1500);
        }
      } else {
        // Standard JSON mode
        const data = await response.json();
        const replyText = typeof data.reply === 'string' ? data.reply.trim() : '';
        if (!replyText) {
          throw new Error(data.error || 'The AI tutor returned an empty response. Please try again.');
        }

        const robotMsg: ChatMessage = {
          id: robotMsgId,
          sender: 'robot',
          text: replyText,
          timestamp: Date.now(),
          grade,
          subject,
          suggestedPrompts: data.suggestedFollowUps || [
            'Give me a real-life example',
            'Explain it even simpler!',
            'Quiz me on this!'
          ],
        };

        setMessages((prev) => [...prev, robotMsg]);
        onRobotMessageComplete?.(replyText, subject, grade);
        setRobotState('speaking');
        if (soundEnabled) playSound.robotChirp();

        if (autoSpeakEnabled) {
          setActiveSpeakingMsgId(robotMsg.id);
          onSpeakText(replyText);
        } else {
          setTimeout(() => setRobotState('idle'), 1500);
        }
      }
    } catch (err: any) {
      clearTimeout(timeoutId);
      const isAbort = err?.name === 'AbortError';
      const friendlyError = isAbort
        ? 'That took a little too long. Please check your connection and try again.'
        : err?.message || 'Unable to reach Athenyx right now. Please try again.';

      console.error('Tutor request error:', err);
      setLastFailedQuestion(text);
      setErrorMessage(friendlyError);
      setRobotState('encouraging');
      setTimeout(() => setRobotState('idle'), 2500);
    } finally {
      setIsLoading(false);
      setStreamingMsgId(null);
      inFlightRef.current = false;
      abortControllerRef.current = null;
    }
  }, [inputText, messages, grade, subject, soundEnabled, autoSpeakEnabled, onSpeakText, setRobotState, onChildMessageSent, onRobotMessageComplete]);

  // Automatically send pending prompts launched from Dashboard, Curriculum cards, or Quiz review
  useEffect(() => {
    if (pendingPrompt && pendingPrompt.trim()) {
      const prompt = pendingPrompt.trim();
      onPendingPromptConsumed?.();
      handleSendMessage(prompt);
    }
  }, [pendingPrompt, onPendingPromptConsumed, handleSendMessage]);

  // Automatically send final recognized voice transcript for instant conversational flow
  useEffect(() => {
    if (
      finalVoiceTrigger &&
      finalVoiceTrigger.id > lastVoiceTriggerIdRef.current &&
      finalVoiceTrigger.text.trim()
    ) {
      lastVoiceTriggerIdRef.current = finalVoiceTrigger.id;
      handleSendMessage(finalVoiceTrigger.text.trim());
    }
  }, [finalVoiceTrigger, handleSendMessage]);

  const handleClearChat = () => {
    if (window.confirm('Start a fresh conversation with Athenyx?')) {
      onStopSpeaking();
      const resetMsg: ChatMessage = {
        id: `reset-${Date.now()}`,
        sender: 'robot',
        text: `Fresh workspace ready. What would you like to explore in Grade ${grade}?`,
        timestamp: Date.now(),
        grade,
        suggestedPrompts: [
          'Explain how rainbows form',
          'Solve a math word problem',
          'Tell a story about astronomy'
        ]
      };
      setMessages([resetMsg]);
      setLastFailedQuestion(null);
      setErrorMessage(null);
      if (typeof window !== 'undefined') {
        localStorage.removeItem(`athenyx_chat_g${grade}`);
      }
    }
  };

  const currentSubjectMeta = SUBJECTS.find((s) => s.id === subject) || SUBJECTS[0];

  return (
    <div className="flex flex-col h-full bg-white rounded-2xl sm:rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
      {/* Top Header Bar */}
      <div className="px-3.5 sm:px-6 py-3 sm:py-4 bg-white border-b border-slate-100 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-sm font-semibold text-slate-700 shrink-0">
            🤖
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2 text-xs font-semibold text-slate-800 truncate">
              <span className="truncate">Athenyx Tutor</span>
              <span className="text-slate-300 hidden sm:inline">·</span>
              <span className="text-slate-500 font-normal hidden sm:inline">Grade {grade}</span>
              <span className="text-slate-300 hidden sm:inline">·</span>
              <span className="text-slate-500 font-normal truncate hidden sm:inline">{currentSubjectMeta.title}</span>
            </div>
            <div className="sm:hidden text-[11px] text-slate-500 truncate">
              Grade {grade} · {currentSubjectMeta.title}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              const nextState = !autoSpeakEnabled;
              setAutoSpeakEnabled(nextState);
              if (!nextState && isSpeaking) {
                onStopSpeaking();
              }
            }}
            className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[36px] sm:min-h-0 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              autoSpeakEnabled
                ? 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
            }`}
            title="Toggle whether Athenyx reads replies aloud automatically"
          >
            {autoSpeakEnabled ? (
              <>
                <Volume2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span className="hidden sm:inline">Voice: Active</span>
                <span className="sm:hidden">Voice</span>
              </>
            ) : (
              <>
                <VolumeX className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="hidden sm:inline">Voice: Muted</span>
                <span className="sm:hidden">Muted</span>
              </>
            )}
          </button>

          {isSpeaking && (
            <button
              onClick={onStopSpeaking}
              type="button"
              className="px-2.5 sm:px-3 py-1.5 min-h-[36px] sm:min-h-0 text-xs font-medium text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors flex items-center gap-1.5 animate-pulse whitespace-nowrap shrink-0"
              title="Stop speaking"
            >
              <span className="flex items-center gap-0.5">
                <span className="w-0.5 h-2.5 bg-rose-500 animate-bounce" />
                <span className="w-0.5 h-3.5 bg-rose-500 animate-bounce [animation-delay:0.1s]" />
                <span className="w-0.5 h-2 bg-rose-500 animate-bounce [animation-delay:0.2s]" />
              </span>
              <span className="hidden sm:inline">Stop Audio</span>
              <span className="sm:hidden">Stop</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleClearChat}
            className="p-2 min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 sm:p-1.5 flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
            title="Start fresh conversation"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Voice Status Alert */}
      {isListening && (
        <div className="bg-sky-50 text-sky-800 border-b border-sky-100 px-3.5 sm:px-6 py-2.5 text-xs font-medium flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 bg-sky-500 rounded-full animate-ping shrink-0" />
            <span className="truncate">Listening... speak your question!</span>
          </div>
          <button
            onClick={onStopListening}
            className="text-xs bg-white text-sky-700 font-semibold px-3 py-1.5 rounded-md border border-sky-200 hover:bg-sky-50 whitespace-nowrap shrink-0"
          >
            Done
          </button>
        </div>
      )}

      {voiceError && (
        <div className="bg-amber-50 text-amber-900 border-b border-amber-200 px-3.5 sm:px-6 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{voiceError}</span>
          </div>
          <button
            onClick={() => inputRef.current?.focus()}
            className="text-indigo-700 underline font-semibold whitespace-nowrap shrink-0"
          >
            Use Keyboard
          </button>
        </div>
      )}

      {/* Subject Filter Bar */}
      <div className="px-3.5 sm:px-6 py-2 bg-slate-50/70 border-b border-slate-100 flex items-center gap-2 overflow-x-auto no-scrollbar">
        <span className="text-[11px] sm:text-xs font-medium text-slate-400 shrink-0">Subject:</span>
        <div className="flex items-center gap-1">
          {SUBJECTS.map((s) => {
            const isActive = s.id === subject;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSubjectChange(s.id)}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5 ${
                  isActive
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80 font-semibold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <span>{s.icon}</span>
                <span>{s.title}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto p-3.5 sm:p-6 space-y-4 sm:space-y-6">
        {messages.map((message) => {
          const isRobot = message.sender === 'robot';
          const isCurrentlySpeakingThis = activeSpeakingMsgId === message.id && isSpeaking;
          const isCurrentlyStreamingThis = streamingMsgId === message.id;

          return (
            <div
              key={message.id}
              className={`flex flex-col ${isRobot ? 'items-start' : 'items-end'}`}
            >
              <div
                className={`flex gap-2 sm:gap-3 max-w-[94%] sm:max-w-[82%] ${
                  isRobot ? 'flex-row' : 'flex-row-reverse'
                }`}
              >
                <div
                  className={`hidden sm:flex w-7 h-7 rounded-lg items-center justify-center shrink-0 text-xs font-medium select-none ${
                    isRobot ? 'bg-slate-100 text-slate-700' : 'bg-slate-800 text-slate-200'
                  }`}
                >
                  {isRobot ? '🤖' : '👤'}
                </div>

                <div
                  className={`p-3.5 sm:p-4 rounded-2xl text-sm leading-relaxed transition-all break-words min-w-0 ${
                    isRobot
                      ? `bg-slate-50/90 text-slate-800 border rounded-tl-sm ${
                          isCurrentlySpeakingThis
                            ? 'border-indigo-300 ring-2 ring-indigo-100 shadow-xs'
                            : 'border-slate-200/70'
                        }`
                      : 'bg-slate-900 text-white rounded-tr-sm'
                  }`}
                >
                  <p className="whitespace-pre-wrap">
                    {isRobot ? renderFormattedText(message.text) : message.text}
                    {isCurrentlyStreamingThis && (
                      <span className="inline-block w-1.5 h-4 ml-1 align-middle bg-indigo-500 animate-pulse" />
                    )}
                  </p>

                  {isRobot && !isCurrentlyStreamingThis && (
                    <div className="mt-3 pt-2.5 border-t border-slate-200/60 flex items-center justify-between gap-2 text-xs text-slate-500">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isCurrentlySpeakingThis ? (
                          <span className="flex items-center gap-1 text-indigo-600 font-semibold text-[11px]">
                            <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 animate-ping" />
                            <span>Speaking</span>
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-slate-400 truncate">Athenyx Voice</span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handlePlayMessageAudio(message.id, message.text)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[32px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          isCurrentlySpeakingThis
                            ? 'bg-rose-50 text-rose-600 hover:bg-rose-100'
                            : 'bg-white hover:bg-indigo-50 text-indigo-600 border border-slate-200/80 shadow-2xs'
                        }`}
                        title={isCurrentlySpeakingThis ? 'Pause speaking' : 'Have Athenyx read this aloud'}
                      >
                        {isCurrentlySpeakingThis ? (
                          <>
                            <Square className="w-3 h-3 fill-rose-600" />
                            <span>Stop Audio</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3.5 h-3.5 text-indigo-600" />
                            <span>Read Aloud</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {isRobot && !isCurrentlyStreamingThis && message.suggestedPrompts && message.suggestedPrompts.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2 sm:ml-10">
                  {message.suggestedPrompts.map((prompt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSendMessage(prompt)}
                      className="text-xs bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 font-medium px-3 py-1.5 rounded-lg border border-slate-200 shadow-2xs transition-colors text-left"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {/* Loading Indicator (only shown briefly before first streamed token arrives) */}
        {isLoading && (
          <div className="flex items-center gap-2.5 sm:gap-3 text-slate-500 text-xs">
            <div className="hidden sm:flex w-7 h-7 rounded-lg bg-slate-100 items-center justify-center text-xs">
              🤖
            </div>
            <div className="bg-slate-50 px-4 py-2.5 rounded-xl border border-slate-200/60 flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-bounce" />
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-bounce [animation-delay:0.15s]" />
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-bounce [animation-delay:0.3s]" />
              <span className="text-slate-500 font-medium ml-1">Thinking...</span>
            </div>
          </div>
        )}

        {(errorMessage || lastFailedQuestion) && !isLoading && (
          <div className="sm:ml-10 max-w-md rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-900 space-y-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                {errorMessage || 'Athenyx could not get an answer right now.'}
              </p>
            </div>
            {lastFailedQuestion && (
              <button
                type="button"
                onClick={() => handleSendMessage(lastFailedQuestion)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 hover:text-indigo-900 bg-white border border-amber-200 px-3 py-1.5 min-h-[36px] rounded-lg transition-colors shadow-2xs"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Try Asking Again</span>
              </button>
            )}
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input Dock */}
      <div className="p-2.5 sm:p-4 bg-slate-50/70 border-t border-slate-100">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSendMessage();
          }}
          className="flex items-center gap-2"
        >
          <button
            type="button"
            onClick={isListening ? onStopListening : onStartListening}
            className={`min-w-[44px] min-h-[44px] rounded-xl transition-all duration-200 flex items-center justify-center shrink-0 ${
              isListening
                ? 'bg-rose-500 text-white animate-pulse ring-4 ring-rose-100'
                : 'bg-white text-slate-700 border border-slate-200 hover:border-slate-300 hover:bg-slate-50 shadow-2xs'
            }`}
            title={isListening ? 'Stop listening' : 'Talk to Athenyx using your voice'}
          >
            {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-indigo-600" />}
          </button>

          <input
            ref={inputRef}
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              isListening
                ? 'Listening...'
                : `Ask a Grade ${grade} question...`
            }
            className="flex-1 min-w-0 px-3.5 sm:px-4 min-h-[44px] bg-white rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none text-base sm:text-sm text-slate-900 placeholder:text-slate-400 shadow-2xs"
            disabled={isLoading || Boolean(streamingMsgId)}
          />

          <button
            type="submit"
            disabled={!inputText.trim() || isLoading || Boolean(streamingMsgId)}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center bg-slate-900 hover:bg-slate-800 text-white rounded-xl transition-all disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
            title="Send your question"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>

        <div className="hidden sm:flex items-center justify-between mt-2.5 px-1 text-[11px] text-slate-400">
          <span className="flex items-center gap-1.5">
            <Radio className="w-3 h-3 text-emerald-500" />
            <span>Live streaming & voice ready</span>
          </span>
          <span>Press Enter to send</span>
        </div>
      </div>
    </div>
  );
};
