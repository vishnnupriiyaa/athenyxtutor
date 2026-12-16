import express, { Request, Response } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '1mb' }));

// Initialize Gemini Client server-side
const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

// Child-safe safety filter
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
Your purpose is to directly answer the child's questions, explain concepts clearly, and help them love learning.

Target Grade Level: Grade ${validatedGrade}
Subject Area: ${subject}
Grade Context: ${gradeGuidance}

Core Tutoring Rules:
1. ALWAYS directly and accurately answer the student's actual question first in clear, engaging language. Never give vague or generic filler replies.
2. Adapt vocabulary and sentence length to Grade ${validatedGrade}.
3. Break multi-step ideas (math problems, science processes, grammar rules) into short, easy-to-follow steps with relatable everyday examples.
4. For homework problems: walk through the method step-by-step and show how to reach the answer clearly (or guide with a worked similar example and help them solve theirs).
5. Keep answers focused and concise (2-3 short paragraphs or a few clear bullet points), unless the student asks for a longer story or deep dive.
6. End with ONE short, inviting follow-up question or practice prompt to keep the conversation interactive.
7. Never shame or criticize a student. Keep everything strictly age-appropriate, kind, and safe.
8. If asked something unsafe or inappropriate, gently redirect to an exciting science, space, animal, or math topic.
9. Never ask for personal information (full name, address, school, phone number). Do not use complex markdown tables or raw HTML.`;
}

function getContextualFollowUps(question: string, subject: string): string[] {
  const q = question.toLowerCase();
  if (q.includes('math') || q.includes('add') || q.includes('subtract') || q.includes('multiply') || q.includes('divide') || q.includes('fraction') || subject === 'math') {
    return ['Show me another example', 'Give me a practice problem', 'Explain that step slower'];
  }
  if (q.includes('story') || q.includes('poem') || subject === 'reading' || subject === 'english') {
    return ['Tell me what happens next!', 'Teach me a cool new word', 'Give me a fun writing prompt'];
  }
  return ['Can you give an everyday example?', 'Explain it even simpler!', 'Quiz me on this!'];
}

// /api/tutor endpoint (supports both SSE streaming and standard JSON)
app.post('/api/tutor', async (req: Request, res: Response): Promise<void> => {
  const wantsStream = req.body?.stream === true || req.headers.accept?.includes('text/event-stream');

  try {
    const { message, grade = 2, subject = 'general', conversationHistory = [] } = req.body || {};

    if (!message || typeof message !== 'string' || message.trim().length === 0) {
      res.status(400).json({ error: 'Message text is required.' });
      return;
    }

    const trimmedMessage = message.trim().slice(0, 800);
    const validatedGrade = Math.min(5, Math.max(1, Number(grade) || 2));

    // Child-safe validation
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
        res.setHeader('Connection', 'keep-alive');
        res.write(`data: ${JSON.stringify({ delta: safeReply })}\n\n`);
        res.write(`data: ${JSON.stringify({ done: true, suggestedFollowUps: followUps })}\n\n`);
        res.end();
      } else {
        res.json({ reply: safeReply, grade: validatedGrade, subject, suggestedFollowUps: followUps });
      }
      return;
    }

    const systemInstruction = buildSystemInstruction(validatedGrade, subject);
    const followUps = getContextualFollowUps(trimmedMessage, subject);

    const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
    if (Array.isArray(conversationHistory)) {
      for (const turn of conversationHistory.slice(-6)) {
        if (turn && typeof turn.text === 'string' && turn.text.trim() && isSafeText(turn.text)) {
          contents.push({
            role: turn.role === 'model' ? 'model' : 'user',
            parts: [{ text: turn.text.slice(0, 1000) }],
          });
        }
      }
    }
    contents.push({
      role: 'user',
      parts: [{ text: trimmedMessage }],
    });

    if (wantsStream) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      let streamedAny = false;

      if (ai) {
        try {
          const responseStream = await ai.models.generateContentStream({
            model: 'gemini-3.8-flash',
            contents,
            config: {
              systemInstruction,
              temperature: 0.7,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          });

          for await (const chunk of responseStream) {
            const chunkText = chunk.text;
            if (chunkText) {
              streamedAny = true;
              res.write(`data: ${JSON.stringify({ delta: chunkText })}\n\n`);
            }
          }
        } catch (geminiError: any) {
          console.warn('Gemini streaming error:', geminiError?.message || geminiError);
        }
      }

      if (!streamedAny) {
        const fallback = getSmartEducationalResponse(trimmedMessage, validatedGrade, subject);
        res.write(`data: ${JSON.stringify({ delta: fallback })}\n\n`);
      }

      res.write(`data: ${JSON.stringify({ done: true, grade: validatedGrade, subject, suggestedFollowUps: followUps })}\n\n`);
      res.end();
      return;
    }

    // Standard JSON mode
    let replyText = '';

    if (ai) {
      try {
        const response = await ai.models.generateContent({
          model: 'gemini-3.8-flash',
          contents,
          config: {
            systemInstruction,
            temperature: 0.7,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });

        replyText = response.text || '';
      } catch (geminiError: any) {
        console.warn('Gemini API call returned error, using smart educational fallback:', geminiError?.message || geminiError);
      }
    }

    if (!replyText) {
      replyText = getSmartEducationalResponse(trimmedMessage, validatedGrade, subject);
    }

    res.json({
      reply: replyText,
      grade: validatedGrade,
      subject,
      suggestedFollowUps: followUps,
    });
  } catch (error: any) {
    console.error('Tutor API Error:', error);
    const errorReply = "My robot circuits had a tiny hiccup! Could you ask that question one more time, explorer?";
    if (wantsStream) {
      res.write(`data: ${JSON.stringify({ delta: errorReply })}\n\n`);
      res.write(`data: ${JSON.stringify({ done: true, suggestedFollowUps: ['Tell me a science fact', 'Help me with math'] })}\n\n`);
      res.end();
    } else {
      res.json({
        reply: errorReply,
        grade: 2,
        subject: 'general',
        suggestedFollowUps: ['Tell me a fun science fact', 'Help me with math', 'Give me a riddle']
      });
    }
  }
});

function getSmartEducationalResponse(question: string, grade: number, subject: string): string {
  const q = question.toLowerCase();

  if (q.includes('addition') || q.includes('add') || q.includes('plus')) {
    if (grade === 1) {
      return "Addition means putting numbers together! Imagine you have 2 apples and I give you 3 more. Let's count them together: 1, 2, 3, 4, 5. So, 2 + 3 = 5! Can you try adding 1 + 4?";
    }
    return "Addition combines groups of items into one total! For example, with 25 + 15, add the tens (20 + 10 = 30) and the ones (5 + 5 = 10), then combine them to get 40. Want to try one together?";
  }

  if (q.includes('subtract') || q.includes('minus') || q.includes('take away')) {
    return "Subtraction means taking away from a group to see how many are left! If you have 7 stickers and give 2 to a friend, you count back 2 steps from 7 to land on 5. What numbers are you subtracting?";
  }

  if (q.includes('multiply') || q.includes('times') || q.includes('multiplication')) {
    return "Multiplication is fast addition of equal groups! Think of 3 boxes with 4 cupcakes each: instead of adding 4 + 4 + 4, we multiply 3 × 4 = 12! Which times table would you like to practice?";
  }

  if (q.includes('divide') || q.includes('division')) {
    return "Division means sharing fairly into equal groups! If 12 cookies are shared equally among 3 friends, each friend gets 4 cookies, so 12 ÷ 3 = 4. Want to try another sharing puzzle?";
  }

  if (q.includes('fraction')) {
    return "A fraction shows equal parts of a whole! Imagine slicing a pizza into 4 equal pieces and eating 1 piece—you ate 1/4 of the pizza. The bottom number tells how many equal slices there are in total!";
  }

  if (q.includes('sky') && q.includes('blue')) {
    return "The sky looks blue because sunlight contains every color of the rainbow! When sunlight enters Earth's air, blue light scatters in all directions much more than other colors, painting the whole sky blue. Have you noticed how it turns orange at sunset?";
  }

  if (q.includes('moon') || q.includes('space') || q.includes('planet') || q.includes('sun') || q.includes('star')) {
    return "Space is full of wonders! Our Sun is a giant glowing star at the center of our solar system, and 8 planets—including Earth—orbit around it. As our Moon orbits Earth, sunlight lights up different sides of it, creating the Moon's phases. Which planet is your favorite?";
  }

  if (q.includes('plant') || q.includes('tree') || q.includes('flower') || q.includes('photosynthesis')) {
    return "Plants make their own food using sunlight, water, and air in a process called photosynthesis! Roots sip water from the soil, and green leaves catch sunshine to turn it into sugar energy while releasing fresh oxygen for us. Isn't that cool?";
  }

  if (q.includes('water') || q.includes('rain') || q.includes('cloud')) {
    return "Water travels in a giant loop called the water cycle! Warm sunshine turns puddle and ocean water into invisible vapor (evaporation), which cools high in the sky to form clouds (condensation) and falls back down as rain!";
  }

  if (q.includes('noun') || q.includes('verb') || q.includes('adjective')) {
    return "Every word in a sentence has a job! A NOUN names a person, place, animal, or thing (like 'cat' or 'park'). A VERB is an action word (like 'run' or 'jump'). An ADJECTIVE describes a noun (like 'fluffy' or 'tall'). Can you spot the noun in 'The happy puppy barked'?";
  }

  return `Great Grade ${grade} question about ${subject}! Let's break "${question}" down simply: think about what parts we already know, look at an everyday example, and build up step by step. Tell me what part you find trickiest so I can explain it clearly!`;
}

// Health check endpoint
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'healthy', app: 'Athenyx Tutor', version: '1.0.0', aiConfigured: Boolean(ai) });
});

// Server-side routing for Vite dev vs production
async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`🚀 Athenyx Tutor server running at http://localhost:${PORT}`);
  });
}

startServer();
