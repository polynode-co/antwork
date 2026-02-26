import { BaseTool } from '@google/adk';
import type { LlmRequest } from '@google/adk';

/**
 * ADK tool that adds Vertex AI Search (datastore) retrieval grounding
 * to the LLM request. Follows the same pattern as the built-in GoogleSearchTool.
 *
 * This tool doesn't execute locally — it tells Gemini to ground its response
 * using the workspace's indexed website content via Vertex AI Search.
 */
export class VertexAiSearchTool extends BaseTool {
  private readonly datastorePath: string;

  constructor(dataStoreId: string) {
    super({
      name: 'vertex_ai_search',
      description: 'Vertex AI Search retrieval grounding from workspace datastore',
    });

    const projectId = process.env.GOOGLE_CLOUD_PROJECT
      || process.env.NEXT_PUBLIC_PROJECT_ID
      || 'antwork-app-dev-01';
    const location = process.env.VERTEX_AI_SEARCH_LOCATION || 'global';

    this.datastorePath = `projects/${projectId}/locations/${location}/collections/default_collection/dataStores/${dataStoreId}`;
  }

  // Retrieval is handled server-side by Gemini, no client execution needed
  runAsync(): Promise<unknown> {
    return Promise.resolve();
  }

  async processLlmRequest({ llmRequest }: { llmRequest: LlmRequest }): Promise<void> {
    llmRequest.config = llmRequest.config || {};
    llmRequest.config.tools = llmRequest.config.tools || [];

    llmRequest.config.tools.push({
      retrieval: {
        vertexAiSearch: {
          datastore: this.datastorePath,
        },
      },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
  }
}
