import { GoogleGenAI, ThinkingLevel } from '@google/genai';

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
4. For homework problems: walk through the method step-by-step and show how to reach the answer clearly.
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

export default async function handler(req: ServerlessRequest, res: ServerlessResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const acceptHeader = typeof req.headers?.accept === 'string' ? req.headers.accept : '';
  const wantsStream = req.body?.stream === true || acceptHeader.includes('text/event-stream');

  try {
    const { message, grade = 2, subject = 'general', conversationHistory = [] } = req.body || {};

    if (!message || typeof message !== 'string' || message.trim().length === 0) {
      return res.status(400).json({ error: 'Message text is required.' });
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
        console.warn('Gemini API call returned error, using fallback:', geminiError?.message || geminiError);
      }
    }

    if (!replyText) {
      replyText = getSmartEducationalResponse(trimmedMessage, validatedGrade, subject);
    }

    return res.json({
      reply: replyText,
      grade: validatedGrade,
      subject,
      suggestedFollowUps: followUps,
    });
  } catch (error: any) {
    console.error('Vercel Tutor API Error:', error);
    return res.json({
      reply: "Hello explorer! In learning, every question is a great step forward! What would you like to explore next?",
      grade: 2,
      subject: 'general',
      suggestedFollowUps: ['Tell me a fun science fact', 'Help me with math', 'Give me a riddle']
    });
  }
}

function getSmartEducationalResponse(question: string, grade: number, subject: string): string {
  const q = question.toLowerCase();

  if (q.includes('addition') || q.includes('add') || q.includes('plus')) {
    if (grade === 1) {
      return "Addition means putting numbers together! Imagine you have 2 apples and I give you 3 more. Let's count them together: 1, 2, 3, 4, 5. So, 2 + 3 = 5! Can you try adding 1 + 4?";
    }
    return "Addition combines groups of items into one total! For example, with 25 + 15, add the tens (20 + 10 = 30) and the ones (5 + 5 = 10), then combine them to get 40. Want to try one together?";
  }

  if (q.includes('multiply') || q.includes('times') || q.includes('multiplication')) {
    return "Multiplication is fast addition of equal groups! Think of 3 boxes with 4 cupcakes each: instead of adding 4 + 4 + 4, we multiply 3 × 4 = 12! Which times table would you like to practice?";
  }

  if (q.includes('sky') && q.includes('blue')) {
    return "The sky looks blue because sunlight contains every color of the rainbow! When sunlight enters Earth's air, blue light scatters in all directions much more than other colors, painting the whole sky blue.";
  }

  if (q.includes('moon') || q.includes('space') || q.includes('planet')) {
    return "The Moon does not actually change shape! As the Moon orbits around Earth, the Sun shines on different parts of it, creating the phases of the Moon. What phase is your favorite?";
  }

  if (q.includes('plant') || q.includes('tree') || q.includes('flower')) {
    return "Plants make their own food using sunlight, water, and air in a process called photosynthesis! Roots drink water from the soil, and green leaves catch sunshine to turn it into sugar energy while releasing oxygen.";
  }

  if (q.includes('noun') || q.includes('verb') || q.includes('adjective')) {
    return "Every word in a sentence has a job! A NOUN names a person, animal, place, or thing (like 'dolphin' or 'school'). A VERB is an action word (like 'jump'). An ADJECTIVE describes things (like 'shiny'). Can you spot the noun in 'The dog ran'?";
  }

  return `Great Grade ${grade} question about ${subject}! Let's break "${question}" down simply: think about what parts we already know, look at an everyday example, and build up step by step. Tell me what part you find trickiest so I can explain it clearly!`;
}
