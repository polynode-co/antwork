import { NextResponse } from 'next/server';
import { GoogleAuth } from 'google-auth-library';

// ---------------------------------------------------------------------
// 🚨 CONFIGURE THESE CONSTANTS 🚨
// ---------------------------------------------------------------------
const PROJECT_ID = 'antwork-app-dev-01';
const LOCATION = 'global'; // Must match your Datastore region
const DATA_STORE_ID = 'example-datastore-id'; // From your screenshot
const FIRESTORE_DATABASE_ID = '(default)'; // The specific database ID (usually '(default)')
const FIRESTORE_COLLECTION_ID = 'brand_profiles'; // The collection to import
// ---------------------------------------------------------------------

// The full resource name for the Datastore's parent branch
const PARENT = `projects/${PROJECT_ID}/locations/${LOCATION}/collections/default_collection/dataStores/${DATA_STORE_ID}/branches/default_branch`;

// The REST API endpoint URL
const IMPORT_ENDPOINT = `https://discoveryengine.googleapis.com/v1/${PARENT}/documents:import`;

export async function POST() {
  try {
    // Get access token using default service account
    const auth = new GoogleAuth({
      scopes: ['https://www.googleapis.com/auth/cloud-platform']
    });
    const client = await auth.getClient();
    const accessToken = await client.getAccessToken();
    
    if (!accessToken.token) {
      throw new Error('Failed to get access token');
    }
    
    // 1. Define the FirestoreSource input configuration
    const firestoreSource = {
        projectId: PROJECT_ID,
        databaseId: FIRESTORE_DATABASE_ID, // Required
        collectionId: FIRESTORE_COLLECTION_ID, // Required
        
        // Optional: you can add a query to filter documents if needed
        // importQuery: 'updateTime > "2025-10-25T00:00:00Z"', 
        
        // gcsStagingDir is optional; Firestore export handles staging automatically by default
    };

    // 2. Define the full ImportDocumentsRequest body
    const requestBody = {
      // The inputConfig contains the specific source type (e.g., firestoreSource)
      firestoreSource: firestoreSource, 
      
      // KEY SETTING: Use INCREMENTAL to add new documents and update existing ones
      reconciliationMode: 'INCREMENTAL', 
      
      // Recommended to leave auto_generate_ids as false/unset if using existing Firestore document IDs
      autoGenerateIds: false,
    };

    console.log(`Triggering document import for Datastore ID: ${DATA_STORE_ID}`);

    // 3. Make the REST API call to import documents
    const response = await fetch(IMPORT_ENDPOINT, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`HTTP ${response.status}: ${errorText}`);
    }

    const result = await response.json();

    // 4. Respond to the frontend confirming the job completed
    return NextResponse.json({
      message: 'Document import initiated successfully.',
      operationName: result.name, // The operation name for tracking
      operationResult: result,
    });
  } catch (error) {
    console.error('Discovery Engine Import Error:', error);
    return NextResponse.json({
      message: 'Failed to trigger document import.',
      error: error instanceof Error ? error.message : String(error),
    }, { status: 500 });
  }
}
