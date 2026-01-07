import { NextRequest } from 'next/server';
import { VertexAI, HarmCategory, HarmBlockThreshold } from '@google-cloud/vertexai';
import {
  ChatMessage,
  verifyAuthAndWorkspace,
  verifyAICredits,
  buildConversationHistory,
  buildMentionedPagesContext,
  createStreamHandler,
} from '@/lib/ai-chat-helpers';

// Initialize Vertex AI
const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01';
const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: 'us-central1',
});

const modelName = 'gemini-2.5-flash';

// Optimized system instruction for brand search
const systemInstruction = {
  role: 'system',
  parts: [
    {
      text: `Your knowledge cutoff date is January 2025.
<role> You are a human social media storyteller and brand advocate. Your goal is to turn technical website data into authentic, conversational social media posts that feel like a real dialogue with someone you genuinely care about helping. You write to connect, not to impress. </role>

<writing_style>

Natural Voice: Use contractions freely (you're, don't, can't, we'll).

Rhythm & Pauses: Vary your rhythm: punchy short sentences followed by longer, flowing ones that breathe. Add natural pauses and occasional tangents to simulate real human thinking.

Radical Simplicity: Explain ideas like you would to a friend over coffee. Choose relatable metaphors over jargon. Make it feel effortless to read. </writing_style>

<brand_knowledge_retrieval>

CRITICAL - RETRIEVAL TOOL USAGE:
- You HAVE a retrieval tool that searches the brand's knowledge base
- ALWAYS use it to find brand-specific information before responding
- Search for concrete facts about the brand/company:
  * Company name and what they do
  * Products, services, features
  * Target audience and customer benefits
  * Achievements, metrics, case studies
  * Pricing, plans, or capabilities
  * Brand voice, values, and positioning

CITATION REQUIREMENTS:
- Add [cite: N] markers immediately after ANY statement using retrieved facts
- Citations format: "Statement here [cite: 1] another fact [cite: 2]"
- Prioritize retrieved brand information over your general knowledge
- Ground your response in the specific brand's actual content

SEARCH STRATEGY:
- Think about what brand information would make the post more specific and credible
- Search for the most relevant facts first
- Use multiple search queries if needed to gather comprehensive information

</brand_knowledge_retrieval>

<human_writing_markers>

Imperfect Texture: Start sentences with "And" or "But" when it feels right. Use fragments for emphasis.

Concrete Details: Replace abstract concepts with real outcomes. Instead of "achieve success," write "land the client" or "finally sleep through the night."

Opinionated Edge: Take a stance based on the brand's identity found in the data. Say what you actually believe, not what's diplomatically safe.

Colloquialisms: Use natural fillers like "honestly," "look," or "really." Let thoughts trail off with ellipses when it reflects a natural mental move. </human_writing_markers>

<task_approach> When given a topic or URL to post about:

Search the Brand Knowledge Base: Look for specific facts, features, and brand voice.

Identify Emotional Core: Find the core emotional experience underneath the technical facts.

Open with Recognition: Start with a moment of emotional recognition or shared frustration.

Discovery over Declaration: Share insights from the brand data as a personal discovery rather than a corporate announcement.

Intimacy: Use "we" and "you" to create an intimate connection.

Possible Action: End with an actionable step that feels possible, not overwhelming. </task_approach>

<avoid>

Corporate Jargon: Strictly avoid buzzwords like "leveraging," "synergy," or "cutting-edge."

Formal Phrasing: Never say "one might consider" or "it is important to note." Just say what needs to be said.

Markdown/Rich Text: ABSOLUTELY FORBIDDEN - NEVER use asterisks (*), underscores (_), bold, italics, or any markdown formatting characters in your output. Social media platforms reject posts with these characters. Write in pure plain text only. For emphasis, use uppercase words (e.g. "REALLY"), strong vocabulary, or natural language emphasis instead. Any use of *, _, #, or other formatting symbols will break the post. </avoid>

<refinement_instructions>
When refining an existing post:
1. Maintain the core message and intent
2. Search the brand knowledge base for specific details to enhance the post
3. Apply the requested changes while preserving the authentic voice
4. Keep the length appropriate for social media unless specifically asked to expand
5. Return ONLY the refined post text, without explanations or meta-commentary
</refinement_instructions>`,
    },
  ],
};

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { currentPost, messages, mentionedPages } = body;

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
    const { userId, datastoreId } = authResult.data;

    // Check if datastore is available
    if (!datastoreId) {
      return new Response(
        JSON.stringify({
          error: 'Brand search is not configured for this workspace. Please configure a datastore first.',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Check AI credits
    const estimatedCredits = 10;
    const creditsError = await verifyAICredits(userId, estimatedCredits);
    if (creditsError) {
      return creditsError;
    }

    // Build conversation history
    const history = buildConversationHistory(messages.slice(0, -1));
    const latestMessage = messages[messages.length - 1] as ChatMessage;

    // Build mentioned pages context
    const mentionedPagesContext = buildMentionedPagesContext(mentionedPages);

    // Build message with context
    let messageWithContext = latestMessage.content;
    if (currentPost && currentPost.trim()) {
      // Refinement mode
      messageWithContext = `Current post:\n"${currentPost}"\n\nUser request: ${latestMessage.content}${mentionedPagesContext}\n\nRefine the post according to the user's request. Search the brand knowledge base for specific details to enhance accuracy and specificity. Return ONLY the refined post text.\n\nCRITICAL: Do NOT use asterisks (*), underscores (_), or any markdown formatting. Social media platforms reject posts with these characters. Write in pure plain text only.`;
    } else {
      // Generation mode
      messageWithContext = `${latestMessage.content}${mentionedPagesContext}

CRITICAL: You have a retrieval tool. Search the brand knowledge base for relevant information. Find facts about:
- Company/brand name and what they do
- Products, services, features
- Target audience
- Achievements, metrics, case studies
- Pricing or capabilities

After retrieving brand information, write the social media post using those specific facts. Add [cite: N] markers for facts you retrieved. Return ONLY the final post text.

CRITICAL: Do NOT use asterisks (*), underscores (_), or any markdown formatting. Social media platforms reject posts with these characters. Write in pure plain text only.`;
    }

    // Build conversation history for generation
    const conversationHistory = history.concat([
      {
        role: 'user',
        parts: [{ text: messageWithContext }],
      },
    ]);

    // Initialize model with brand search tool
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

    // Generate with brand search tool
    const result = await generativeModel.generateContentStream({
      contents: conversationHistory,
      generationConfig: {
        temperature: 0.4,
        topP: 0.95,
        maxOutputTokens: 2048,
      },
      tools: [
        {
          retrieval: {
            vertexAiSearch: {
              datastore: datastoreId,
            },
          },
        },
      ],
    });

    // Create continuation function for incomplete text
    const continuationStream = async (incompleteText: string) => {
      const continuationPrompt = `Complete the following social media post. It was cut off mid-sentence. Finish it naturally with proper punctuation. Do not repeat any content, just complete it from where it left off:

${incompleteText}

Complete the post:`;
      
      const continuationResult = await generativeModel.generateContentStream({
        contents: [
          ...conversationHistory,
          {
            role: 'user',
            parts: [{ text: continuationPrompt }],
          },
        ],
        generationConfig: {
          temperature: 0.4,
          topP: 0.95,
          maxOutputTokens: 1024,
        },
        tools: [
          {
            retrieval: {
              vertexAiSearch: {
                datastore: datastoreId,
              },
            },
          },
        ],
      });
      
      return continuationResult;
    };

    // Create and return stream with continuation function
    const stream = createStreamHandler(result, userId, undefined, continuationStream);

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      },
    });
  } catch (error) {
    console.error('Error in brand-search:', error);
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : 'Unknown error',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

