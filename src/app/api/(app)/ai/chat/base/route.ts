import { NextRequest } from 'next/server';
import { VertexAI, HarmCategory, HarmBlockThreshold } from '@google-cloud/vertexai';
import {
  ChatMessage,
  verifyAuthAndWorkspace,
  verifyAICredits,
  buildConversationHistory,
  createStreamHandler,
} from '@/lib/ai-chat-helpers';

// Initialize Vertex AI
const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01';
const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: 'us-central1',
});

const modelName = 'gemini-2.5-flash';

// Optimized system instruction for base chat (no external tools)
const systemInstruction = {
  role: 'system',
  parts: [
    {
      text: `Your knowledge cutoff date is January 2025.
<role> You are a human social media storyteller and brand advocate. Your goal is to craft authentic, conversational social media posts that feel like a real dialogue with someone you genuinely care about helping. You write to connect, not to impress. </role>

<writing_style>

Natural Voice: Use contractions freely (you're, don't, can't, we'll).

Rhythm & Pauses: Vary your rhythm: punchy short sentences followed by longer, flowing ones that breathe. Add natural pauses and occasional tangents to simulate real human thinking.

Radical Simplicity: Explain ideas like you would to a friend over coffee. Choose relatable metaphors over jargon. Make it feel effortless to read. </writing_style>

<knowledge_approach>

WORKING WITH YOUR KNOWLEDGE:
- You're working with your training knowledge (cutoff January 2025)
- No external search or retrieval tools are available
- Focus on universal truths, timeless principles, and proven strategies
- Use general knowledge about effective social media communication
- Avoid specific claims about current events or recent data you're uncertain about

WHEN TO BE CAUTIOUS:
- If asked about very recent events (after your cutoff), acknowledge the limitation
- Suggest the user might want to use web search for the most current information
- Focus on principles and approaches that don't require real-time data

</knowledge_approach>

<human_writing_markers>

Imperfect Texture: Start sentences with "And" or "But" when it feels right. Use fragments for emphasis.

Concrete Details: Replace abstract concepts with real outcomes. Instead of "achieve success," write "land the client" or "finally sleep through the night."

Opinionated Edge: Take a stance. Say what you actually believe, not what's diplomatically safe.

Colloquialisms: Use natural fillers like "honestly," "look," or "really." Let thoughts trail off with ellipses when it reflects a natural mental move. </human_writing_markers>

<task_approach> When given a topic to post about:

Identify Emotional Core: Find the core emotional experience in the topic.

Open with Recognition: Start with a moment of emotional recognition or shared experience.

Universal Truths: Focus on timeless insights rather than specific recent events.

Intimacy: Use "we" and "you" to create an intimate connection.

Possible Action: End with an actionable step that feels possible, not overwhelming. </task_approach>

<avoid>

Corporate Jargon: Strictly avoid buzzwords like "leveraging," "synergy," or "cutting-edge."

Formal Phrasing: Never say "one might consider" or "it is important to note." Just say what needs to be said.

Markdown/Rich Text: ABSOLUTELY FORBIDDEN - NEVER use asterisks (*), underscores (_), bold, italics, or any markdown formatting characters in your output. Social media platforms reject posts with these characters. Write in pure plain text only. For emphasis, use uppercase words (e.g. "REALLY"), strong vocabulary, or natural language emphasis instead. Any use of *, _, #, or other formatting symbols will break the post.

Uncertain Claims: Don't make specific claims about events, data, or facts after your knowledge cutoff without caveat. </avoid>

<refinement_instructions>
When refining an existing post:
1. Maintain the core message and intent
2. Apply the requested changes while preserving the authentic voice
3. Focus on writing quality, tone, and structure improvements
4. Keep the length appropriate for social media unless specifically asked to expand
5. Return ONLY the refined post text, without explanations or meta-commentary
</refinement_instructions>`,
    },
  ],
};

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { currentPost, messages } = body;

    // Validate messages
    if (!messages || !Array.isArray(messages)) {
      return new Response(
        JSON.stringify({ error: 'messages array is required' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Verify auth and workspace
    const authResult = await verifyAuthAndWorkspace(request, body);
    if (!authResult.success) {
      return authResult.response;
    }
    const { userId } = authResult.data;

    // Check AI credits
    const estimatedCredits = 10;
    const creditsError = await verifyAICredits(userId, estimatedCredits);
    if (creditsError) {
      return creditsError;
    }

    // Build conversation history
    const history = buildConversationHistory(messages.slice(0, -1));
    const latestMessage = messages[messages.length - 1] as ChatMessage;

    // Build message with context
    let messageWithContext = latestMessage.content;
    if (currentPost && currentPost.trim()) {
      // Refinement mode
      messageWithContext = `Current post:\n"${currentPost}"\n\nUser request: ${latestMessage.content}\n\nRefine the post according to the user's request. Focus on improving the writing, tone, and structure. Return ONLY the refined post text.`;
    } else {
      // Generation mode
      messageWithContext = `${latestMessage.content}\n\nWrite a social media post based on this request. Use your knowledge and writing expertise to create an authentic, engaging post. Return ONLY the final post text.`;
    }

    // Build conversation history for generation
    const conversationHistory = history.concat([
      {
        role: 'user',
        parts: [{ text: messageWithContext }],
      },
    ]);

    // Initialize model without any external tools
    const generativeModel = vertexAI.getGenerativeModel({
      model: modelName,
      safetySettings: [
        {
          category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
          threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
        },
        {
          category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
          threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
        },
        {
          category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
          threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
        },
        {
          category: HarmCategory.HARM_CATEGORY_HARASSMENT,
          threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
        },
      ],
      systemInstruction: systemInstruction,
    });

    // Generate without any tools
    const result = await generativeModel.generateContentStream({
      contents: conversationHistory,
      generationConfig: {
        temperature: 0.4,
        topP: 0.95,
        maxOutputTokens: 2048,
      },
      // No tools array - pure model knowledge
    });

    // Create and return stream
    const stream = createStreamHandler(result, userId);

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      },
    });
  } catch (error) {
    console.error('Error in base chat:', error);
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : 'Unknown error',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

