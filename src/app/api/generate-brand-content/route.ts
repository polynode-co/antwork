import { NextRequest, NextResponse } from 'next/server';
import { GoogleAuth } from 'google-auth-library';

// ---------------------------------------------------------------------
// 🚨 CONFIGURE THESE CONSTANTS 🚨
// ---------------------------------------------------------------------
const PROJECT_ID = 'antwork-app-dev-01';
const LOCATION = 'global';
const ENGINE_ID = 'antwork-rag-engine-dev-01';
const SERVING_CONFIG_ID = 'default_search';
// ---------------------------------------------------------------------

// The Discovery Engine answer endpoint
const ANSWER_ENDPOINT = `https://discoveryengine.googleapis.com/v1alpha/projects/${PROJECT_ID}/locations/${LOCATION}/collections/default_collection/engines/${ENGINE_ID}/servingConfigs/${SERVING_CONFIG_ID}:answer`;

export async function POST(req: NextRequest) {
  try {
    const query = await req.text();

    console.log('API Request Body (plain text):', query);

    if (!query || query.trim() === '') {
      return NextResponse.json(
        { error: 'query is required' },
        { status: 400 }
      );
    }

    // Get access token using default service account
    const auth = new GoogleAuth({
      scopes: ['https://www.googleapis.com/auth/cloud-platform']
    });
    const client = await auth.getClient();
    const accessToken = await client.getAccessToken();
    
    if (!accessToken.token) {
      throw new Error('Failed to get access token');
    }

    // Build the answer request using the formatted query
    const answerRequest = {
      query: {
        text: query, // Use the formatted query as the search query
        queryId: ""
      },
      session: "",
      answerGenerationSpec: {
        ignoreAdversarialQuery: true,
        ignoreNonAnswerSeekingQuery: true,
        ignoreLowRelevantContent: true,
        multimodalSpec: {},
        includeCitations: true,
        promptSpec: {
          preamble: `You are given a query with specific requirements for generating a social media post. Use the brand profile information to create a tailored post that matches the requirements.`
        },
        modelSpec: {
          modelVersion: "stable"
        }
      }
    };

    console.log(`Getting answer from Discovery Engine for query: ${query}`);

    // Make the answer request to Discovery Engine
    const response = await fetch(ANSWER_ENDPOINT, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(answerRequest),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`HTTP ${response.status}: ${errorText}`);
    }

    const answerResult = await response.json();

    console.log('Discovery Engine Answer Response:', JSON.stringify(answerResult, null, 2));

    // Extract the answer text from the response
    const answerText = answerResult.answer?.answerText || '';

    if (!answerText) {
      throw new Error('No answer text received from Discovery Engine');
    }

    return NextResponse.json({
      success: true,
      content: answerText, // Use the answerText directly
      query: query,
      rawResponse: answerResult // Include raw response for debugging
    });

  } catch (error) {
    console.error('Discovery Engine Search Error:', error);
    return NextResponse.json({
      error: 'Failed to generate tailored content',
      details: error instanceof Error ? error.message : String(error),
    }, { status: 500 });
  }
}
