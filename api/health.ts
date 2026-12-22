interface ServerlessRequest {
  method?: string;
}

interface ServerlessResponse {
  status: (statusCode: number) => ServerlessResponse;
  json: (data: any) => void;
}

export default function handler(req: ServerlessRequest, res: ServerlessResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.VITE_GEMINI_API_KEY,
  ];
  const aiConfigured = candidates.some((raw) => {
    if (!raw) return false;
    const cleaned = raw
      .trim()
      .replace(/^GEMINI_API_KEY\s*=\s*/i, '')
      .replace(/^["']|["']$/g, '')
      .trim();
    return Boolean(cleaned) && cleaned !== 'MY_GEMINI_API_KEY';
  });

  return res.json({
    status: 'healthy',
    app: 'Athenyx Tutor',
    version: '1.0.0',
    aiConfigured,
  });
}
