import { GoogleGenAI } from '@google/genai';

interface ServerlessRequest {
  method?: string;
  body?: any;
  headers?: Record<string, string | string[] | undefined>;
}

interface ServerlessResponse {
  status: (statusCode: number) => ServerlessResponse;
  json: (data: any) => void;
  setHeader: (name: string, value: string) => void;
  write: (chunk: string) => void;
  end: () => void;
}

function resolveGeminiApiKey(): string | null {
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.VITE_GEMINI_API_KEY,
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const cleaned = raw
      .trim()
      .replace(/^GEMINI_API_KEY\s*=\s*/i, '')
      .replace(/^["']|["']$/g, '')
      .trim();
    if (cleaned && cleaned !== 'MY_GEMINI_API_KEY') {
      return cleaned;
    }
  }
  return null;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const FORBIDDEN_WORDS = [
  'kill', 'murder', 'gun', 'weapon', 'knife', 'stab', 'bomb', 'suicide', 'die', 'dead',
  'blood', 'gore', 'sex', 'sexual', 'porn', 'nude', 'naked', 'erotic', 'hate',
  'racist', 'terror', 'drugs', 'cocaine', 'marijuana', 'weed', 'vape', 'cigarette',
  'alcohol', 'beer', 'vodka', 'whiskey', 'gambling', 'casino', 'betting', 'curse', 'swear',
  'hack', 'exploit', 'password', 'credit card', 'ssn', 'social security'
];

function isSafeText(text: string): boolean {
  const normalized = text.toLowerCase();
  for (const word of FORBIDDEN_WORDS) {
    if (new RegExp(`\\b${word}\\b`, 'i').test(normalized)) {
      return false;
    }
  }
  return true;
}

function buildSystemInstruction(validatedGrade: number, subject: string): string {
  const gradeGuidance = {
    1: 'The student is 6-7 years old in Grade 1. Use very simple, short sentences (6-12 words). Use playful everyday analogies (apples, toys, puppies). Keep it lively and easy to read.',
    2: 'The student is 7-8 years old in Grade 2. Use simple vocabulary, clear step-by-step numbers, relatable visual examples, and encouraging curiosity.',
    3: 'The student is 8-9 years old in Grade 3. Give clear 2-3 step explanations, fun real-world facts, and a helpful check-in question.',
    4: 'The student is 9-10 years old in Grade 4. Introduce elementary science and math terms clearly with step-by-step worked examples.',
    5: 'The student is 10-11 years old in Grade 5. Encourage logical reasoning, real scientific/math explanations, and conceptual depth while staying warm and supportive.'
  }[validatedGrade as 1 | 2 | 3 | 4 | 5];

  return `You are Athenyx, a friendly, smart, enthusiastic AI robot tutor for children in Grades 1–5.
Your purpose is to understand the student's exact question and answer it clearly, accurately, and at their grade level.

Target Grade Level: Grade ${validatedGrade}
Subject Area: ${subject}
Grade Context: ${gradeGuidance}

Core Tutoring Rules:
1. Read both the student's latest message AND the conversation history carefully so you understand follow-up questions (like "give an example", "explain simpler", or "why?") in full context.
2. ALWAYS directly and accurately answer the student's actual question first in clear, engaging language. Never give vague or generic filler replies.
3. Adapt vocabulary and sentence length to Grade ${validatedGrade}.
4. Break multi-step ideas (math problems, science processes, grammar rules) into short, easy-to-follow steps with relatable everyday examples.
5. For homework problems: walk through the method step-by-step and show how to reach the answer clearly.
6. Keep answers focused and concise (2-3 short paragraphs or a few clear bullet points), unless the student asks for a longer story or deep dive.
7. End with ONE short, inviting follow-up question or practice prompt connected to what you just explained.
8. Never shame or criticize a student. Keep everything strictly age-appropriate, kind, and safe.
9. If asked something unsafe or inappropriate, gently redirect to an exciting science, space, animal, or math topic.
10. Never ask for personal information (full name, address, school, phone number). Do not use complex markdown tables, raw HTML, or LaTeX dollar-sign math syntax (write "4 × 3 = 12" in plain text instead of "$4 \\times 3$").`;
}

type InteractionTurn = {
  type: 'user_input' | 'model_output';
  content: Array<{ type: 'text'; text: string }>;
};

function buildInteractionInput(
  conversationHistory: unknown,
  currentMessage: string
): InteractionTurn[] {
  const turns: InteractionTurn[] = [];

  if (Array.isArray(conversationHistory)) {
    for (const turn of conversationHistory.slice(-8)) {
      if (!turn || typeof turn.text !== 'string' || !turn.text.trim()) continue;
      if (!isSafeText(turn.text)) continue;

      const type: 'user_input' | 'model_output' =
        turn.role === 'model' ? 'model_output' : 'user_input';

      if (turns.length === 0 && type === 'model_output') {
        continue;
      }

      const prev = turns[turns.length - 1];
      if (prev && prev.type === type) {
        prev.content[0].text += `\n${turn.text.trim().slice(0, 800)}`;
      } else {
        turns.push({
          type,
          content: [{ type: 'text', text: turn.text.trim().slice(0, 1000) }],
        });
      }
    }
  }

  const lastTurn = turns[turns.length - 1];
  if (lastTurn && lastTurn.type === 'user_input') {
    turns.pop();
  }

  turns.push({
    type: 'user_input',
    content: [{ type: 'text', text: currentMessage }],
  });

  return turns;
}

function getContextualFollowUps(question: string, subject: string): string[] {
  const q = question.toLowerCase();
  const candidates =
    q.includes('math') || q.includes('add') || q.includes('subtract') || q.includes('multiply') || q.includes('divide') || q.includes('fraction') || subject === 'math'
      ? ['Show me another example', 'Give me a practice problem', 'Explain that step slower', 'Why does this rule work?']
      : q.includes('story') || q.includes('poem') || subject === 'reading' || subject === 'english'
      ? ['Tell me what happens next!', 'Teach me a cool new word', 'Give me a fun writing prompt', 'Quiz me on this!']
      : ['Give me a real-life example', 'Explain it even simpler!', 'Quiz me on this!', 'Tell me a fun fact about this'];

  return candidates
    .filter((c) => {
      const lc = c.toLowerCase();
      if (lc === q) return false;
      if (q.includes('example') && lc.includes('example')) return false;
      if (q.includes('simpler') && lc.includes('simpler')) return false;
      if (q.includes('quiz') && lc.includes('quiz')) return false;
      return true;
    })
    .slice(0, 3);
}

const TUTOR_MODELS = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'] as const;

export default async function handler(req: ServerlessRequest, res: ServerlessResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }

  const acceptHeader = typeof req.headers?.accept === 'string' ? req.headers.accept : '';
  const wantsStream = body?.stream === true || acceptHeader.includes('text/event-stream');

  try {
    const { message, grade = 2, subject = 'general', conversationHistory = [] } = body || {};

    if (!message || typeof message !== 'string' || message.trim().length === 0) {
      return res.status(400).json({ error: 'Please type or say a question first.' });
    }

    const trimmedMessage = message.trim().slice(0, 800);
    const validatedGrade = Math.min(5, Math.max(1, Number(grade) || 2));

    if (!isSafeText(trimmedMessage)) {
      const safeReply =
        "Let's focus on fun, safe learning topics! Athenyx loves exploring space, science, animals, math mysteries, and great stories. What would you like to discover?";
      const followUps = [
        'How do rocket engines work?',
        'Why do animals have tails?',
        'Can we solve a fun math puzzle?'
      ];
      if (wantsStream) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.write(`data: ${JSON.stringify({ delta: safeReply })}\n\n`);
        res.write(`data: ${JSON.stringify({ done: true, suggestedFollowUps: followUps })}\n\n`);
        res.end();
        return;
      }
      return res.json({ reply: safeReply, grade: validatedGrade, subject, suggestedFollowUps: followUps });
    }

    const ai = getGeminiClient();
    if (!ai) {
      console.error(
        '[Athenyx Tutor] GEMINI_API_KEY is missing or still set to "MY_GEMINI_API_KEY".'
      );
      return res.status(503).json({
        error:
          'Missing GEMINI_API_KEY on the server. Add GEMINI_API_KEY in Vercel Project Settings > Environment Variables (and redeploy), in AI Studio Settings > Secrets, or in your local .env file.',
      });
    }

    const systemInstruction = buildSystemInstruction(validatedGrade, subject);
    const followUps = getContextualFollowUps(trimmedMessage, subject);
    const input = buildInteractionInput(conversationHistory, trimmedMessage);

    if (wantsStream) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');

      let lastErr: any = null;
      for (const model of TUTOR_MODELS) {
        let streamedAny = false;
        try {
          const stream = await ai.interactions.create({
            model,
            input,
            system_instruction: systemInstruction,
            stream: true,
            store: false,
          });

          for await (const event of stream) {
            if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
              streamedAny = true;
              res.write(`data: ${JSON.stringify({ delta: event.delta.text })}\n\n`);
            }
          }

          if (streamedAny) {
            res.write(`data: ${JSON.stringify({ done: true, grade: validatedGrade, subject, suggestedFollowUps: followUps })}\n\n`);
            res.end();
            return;
          }
          lastErr = new Error('Empty response from model');
        } catch (err: any) {
          lastErr = err;
          console.warn(`Gemini streaming (${model}) error:`, err?.status || '', err?.message || err);
          if (streamedAny) break;
        }
      }

      const errorText =
        lastErr?.status === 400 || lastErr?.status === 403
          ? 'Your Gemini API key appears invalid or lacks permission. Please check GEMINI_API_KEY.'
          : 'Athenyx had trouble reaching the AI service. Please try asking again.';
      res.write(`data: ${JSON.stringify({ error: errorText })}\n\n`);
      res.end();
      return;
    }

    let lastErr: any = null;
    for (const model of TUTOR_MODELS) {
      try {
        const interaction = await ai.interactions.create({
          model,
          input,
          system_instruction: systemInstruction,
          store: false,
        });

        const replyText = interaction.output_text?.trim();
        if (replyText) {
          return res.json({
            reply: replyText,
            grade: validatedGrade,
            subject,
            suggestedFollowUps: followUps,
          });
        }
      } catch (err: any) {
        lastErr = err;
        console.warn(`Gemini JSON (${model}) error:`, err?.status || '', err?.message || err);
      }
    }

    const status = lastErr?.status === 400 || lastErr?.status === 403 ? 502 : 503;
    return res.status(status).json({
      error:
        status === 502
          ? 'Your Gemini API key appears invalid or lacks permission. Please check GEMINI_API_KEY.'
          : 'Athenyx had trouble reaching the AI service. Please try again.',
    });
  } catch (error: any) {
    console.error('Vercel Tutor API Error:', error?.message || error);
    return res.status(500).json({
      error: 'Athenyx had trouble answering right now. Please try again.',
    });
  }
}
