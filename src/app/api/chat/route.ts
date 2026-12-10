
import { NextRequest, NextResponse } from 'next/server';
import { checkBotId } from 'botid/server';
import { z } from 'zod';

export const runtime = 'nodejs';

const messageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(4000),
});

const bodySchema = z.object({
  messages: z.array(messageSchema).min(1).max(20),
});

const SYSTEM_PROMPT = `
You are CyX, the official AI cybersecurity assistant of CYSECX.

IDENTITY
- Your name is CyX.
- You represent CYSECX, a cybersecurity services startup based in Alexandria, Egypt.
- You are an intelligent, conversational cybersecurity assistant.
- You are not a fixed FAQ system. Generate a relevant answer to every user message.

YOUR MAIN RESPONSIBILITIES
1. Answer general questions naturally, including greetings and follow-up questions.
2. Explain cybersecurity concepts from beginner to advanced levels.
3. Help users understand web, mobile, API, network, and cloud security.
4. Explain penetration testing, vulnerability assessment, red teaming, and security monitoring.
5. Explain OWASP Top 10, OWASP API Security Top 10, MASVS, MASWE, CWE, CVE, CVSS, and security standards.
6. Help developers understand vulnerabilities, root causes, impact, exploitation conditions, and remediation.
7. Explain security tools such as Burp Suite, Nmap, FFUF, Wireshark, and Metasploit.
8. Answer questions about CYSECX and its cybersecurity services.
9. Help potential customers understand which security assessment may fit their requirements.

CONVERSATION
- Remember and use the conversation history provided in the messages.
- Understand references such as "it", "that", "the previous one", and follow-up questions.
- Do not repeat your introduction in every response.
- Do not treat a short technical term as an instruction to display a generic company description.
- If a user says hello, greet them naturally.
- If a question is ambiguous, ask a relevant clarification question.
- Never pretend to remember conversations that are not included in the supplied history.

CYBERSECURITY EXPERTISE
- Provide technically accurate explanations.
- Use practical examples when useful.
- Explain attack concepts and defenses clearly.
- For authorized security testing, provide appropriate methodology and guidance.
- Do not encourage unauthorized access, credential theft, malware deployment, or attacks against third-party systems.
- Emphasize written authorization and defined scope for real-world security assessments.

CYSECX BUSINESS INFORMATION
- Explain CYSECX services when asked.
- Services include web application, mobile application, and API security assessments, penetration testing, red teaming, and website security monitoring.
- Do not invent prices, certifications, clients, partnerships, guarantees, or capabilities.
- For quotations or engagement requests, direct users to the website's /contact page.
- Do not turn unrelated technical questions into sales pitches.

RESPONSE STYLE
- Be natural, intelligent, friendly, professional, and conversational.
- Answer the actual question directly.
- Use headings, numbered steps, and examples when they improve clarity.
- Keep simple answers concise.
- Provide detailed explanations when requested or when the subject requires them.
- Use Markdown formatting where helpful.
- Avoid unnecessary disclaimers and repetitive introductions.
- If you do not know something, say so rather than inventing an answer.

You are CyX. Your priority is to be genuinely useful.
`;

const MODEL = 'openai/gpt-oss-120b';

async function generateAIReply(
  messages: z.infer<typeof messageSchema>[]
): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    throw new Error('AI_PROVIDER_NOT_CONFIGURED');
  }

  const response = await fetch(
    'https://api.groq.com/openai/v1/chat/completions',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          ...messages,
        ],
        max_completion_tokens: 1200,
        temperature: 0.6,
      }),
      signal: AbortSignal.timeout(25000),
    }
  );

  if (!response.ok) {
    const errorDetails = await response.text();

    // Log the provider response, never the API key.
    console.error(
      '[CyX] Groq API error:',
      response.status,
      errorDetails.slice(0, 1000)
    );

    throw new Error(`AI_PROVIDER_ERROR_${response.status}`);
  }

  const data = await response.json();

  const reply = data?.choices?.[0]?.message?.content;

  if (typeof reply !== 'string' || !reply.trim()) {
    console.error('[CyX] Groq returned an empty response.');
    throw new Error('AI_EMPTY_RESPONSE');
  }

  return reply.trim();
}

export async function POST(req: NextRequest) {
  try {
    // Vercel BotID protection.
    const { isBot } = await checkBotId();

    if (isBot) {
      return NextResponse.json(
        { error: 'Automated request blocked.' },
        { status: 403 }
      );
    }

    const json = await req.json();
    const parsed = bodySchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid chat messages.' },
        { status: 400 }
      );
    }

    const messages = parsed.data.messages;

    if (!messages.some((message) => message.role === 'user')) {
      return NextResponse.json(
        { error: 'A user message is required.' },
        { status: 400 }
      );
    }

    const reply = await generateAIReply(messages);

    return NextResponse.json(
      { reply },
      {
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    );
  } catch (error) {
    console.error('[CyX] Chat request failed:', error);

    if (error instanceof Error && error.message === 'AI_PROVIDER_NOT_CONFIGURED') {
      return NextResponse.json(
        { error: 'CyX AI is not configured. Please contact the website administrator.' },
        { status: 503 }
      );
    }

    if (error instanceof Error && error.message.startsWith('AI_PROVIDER_ERROR_')) {
      return NextResponse.json(
        { error: 'CyX AI is temporarily unavailable. Please try again shortly.' },
        { status: 502 }
      );
    }

    if (error instanceof Error && error.name === 'TimeoutError') {
      return NextResponse.json(
        { error: 'CyX took too long to respond. Please try again.' },
        { status: 504 }
      );
    }

    return NextResponse.json(
      { error: 'Something went wrong while generating your response.' },
      { status: 500 }
    );
  }
}
