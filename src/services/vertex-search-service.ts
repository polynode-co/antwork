import { 
  SiteSearchEngineServiceClient,
  SearchServiceClient,
  DocumentServiceClient,
  protos 
} from '@google-cloud/discoveryengine';
import { v1beta } from '@google-cloud/discoveryengine';
import { VertexAI } from '@google-cloud/vertexai';
import { getConfig } from '@/lib/config';
import { retryWithBackoff } from '@/lib/utils/retry';

export interface SearchOptions {
  pageSize?: number;
  offset?: number;
}

export interface SearchResult {
  id: string;
  title: string;
  snippet: string;
  uri: string;
}

export interface IndexedPage {
  id: string;
  uri: string;
  title?: string;
  snippet?: string;
}

export interface GroundingChunk {
  uri: string;
  title: string;
}

export interface GroundingSupport {
  segment: string;
  segmentText?: string;
  confidenceScore?: number;
  supportChunkIndices?: number[];
}

export interface GroundedContentResponse {
  content: string;
  groundingMetadata?: {
    groundingChunks: GroundingChunk[];
    groundingSupport: GroundingSupport[];
    retrievalQueries?: string[];
  };
}

interface VertexDocument {
  name?: string;
  structData?: {
    link?: string;
    url?: string;
    title?: string;
    snippet?: string;
    description?: string;
  };
  content?: {
    uri?: string;
    title?: string;
  };
}

interface VertexListDocumentsResponse {
  documents?: VertexDocument[];
  nextPageToken?: string;
}

export class VertexSearchService {
  private dataStoreClient: v1beta.DataStoreServiceClient;
  private engineClient: v1beta.EngineServiceClient;
  private siteSearchClient: SiteSearchEngineServiceClient;
  private searchClient: SearchServiceClient;
  private documentClient: DocumentServiceClient;
  private projectId: string;
  private location: string;
  private vertexAI: VertexAI;

  constructor() {
    // Configure clients with increased timeouts (90 seconds instead of default 30)
    const clientConfig = {
      timeout: 90000, // 90 seconds in milliseconds
    };
    
    this.dataStoreClient = new v1beta.DataStoreServiceClient(clientConfig);
    this.engineClient = new v1beta.EngineServiceClient(clientConfig);
    this.siteSearchClient = new SiteSearchEngineServiceClient(clientConfig);
    this.searchClient = new SearchServiceClient(clientConfig);
    this.documentClient = new DocumentServiceClient(clientConfig);
    const config = getConfig();
    this.projectId = config.projectId;
    this.location = process.env.VERTEX_AI_SEARCH_LOCATION || 'global';
    
    // Initialize Vertex AI for grounded generation
    this.vertexAI = new VertexAI({
      project: this.projectId,
      location: config.location, // Use the main location for Vertex AI
    });
  }

  /**
   * Creates a Data Store for a workspace with specific URLs to index
   * This is used when users select specific pages during onboarding
   */
  async createDataStoreWithUrls(workspaceId: string, domain: string, urls: string[]): Promise<string> {
    // Discovery Engine requires dataStoreId to match pattern: [a-z0-9][a-z0-9-_]*
    // Convert domain to valid datastore ID: lowercase, replace dots and invalid chars with hyphens
    const cleanDomain = domain.replace(/^https?:\/\//, '').replace(/\/$/, '').split('/')[0];
    // Sanitize workspaceId for use in datastore ID
    const cleanWorkspaceId = workspaceId
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '-') // Replace any non-alphanumeric with hyphen
      .replace(/-+/g, '-')         // Replace multiple hyphens with single hyphen
      .replace(/^-|-$/g, '');      // Remove leading/trailing hyphens
    // Combine domain and workspaceId: website-name-workspaceid
    const domainPart = cleanDomain
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '-') // Replace any non-alphanumeric with hyphen
      .replace(/-+/g, '-')         // Replace multiple hyphens with single hyphen
      .replace(/^-|-$/g, '');      // Remove leading/trailing hyphens
    const dataStoreId = `${domainPart}-${cleanWorkspaceId}`;
    
    const parent = `projects/${this.projectId}/locations/${this.location}/collections/default_collection`;

    try {
      // Create an Advanced Site Search data store
      try {
        const [operation] = await retryWithBackoff(
          () => this.dataStoreClient.createDataStore({
            parent,
            dataStoreId,
            createAdvancedSiteSearch: true,
            dataStore: {
              name: `${parent}/dataStores/${dataStoreId}`,
              displayName: `${cleanDomain} ${workspaceId}`,
              industryVertical: 'GENERIC' as unknown as protos.google.cloud.discoveryengine.v1beta.IndustryVertical,
              solutionTypes: ['SOLUTION_TYPE_SEARCH'] as unknown as protos.google.cloud.discoveryengine.v1beta.SolutionType[],
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              contentConfig: 'PUBLIC_WEBSITE' as any,
              advancedSiteSearchConfig: {},
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } as any,
          })
        );
        const [dataStore] = await operation.promise();
        console.log(`[VertexSearchService] Created Data Store: ${dataStore.name}`);
      } catch (error: unknown) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 6) { // ALREADY_EXISTS
          console.log(`[VertexSearchService] Data Store ${dataStoreId} already exists, proceeding...`);
        } else {
          throw error;
        }
      }

      // Add each selected URL as a target site
      const dataStoreName = `${parent}/dataStores/${dataStoreId}`;
      const siteSearchEngine = `${dataStoreName}/siteSearchEngine`;
      
      console.log(`[VertexSearchService] Adding ${urls.length} target site URLs`);
      
      // Wait a moment for consistency
      await new Promise(resolve => setTimeout(resolve, 2000));

      // Add each URL as a target site
      const includeType = protos.google.cloud.discoveryengine.v1.TargetSite.Type.INCLUDE;
      
      for (const url of urls) {
        try {
          // Remove protocol if present - Vertex AI wants URLs without http:// or https://
          const cleanUrl = url.replace(/^https?:\/\//, '');
          console.log(`[VertexSearchService] Adding target site: ${cleanUrl}`);
          
          const [targetSiteOperation] = await retryWithBackoff(
            () => this.siteSearchClient.createTargetSite({
              parent: siteSearchEngine,
              targetSite: {
                providedUriPattern: cleanUrl,
                type: includeType,
                exactMatch: true, // Use exact match for specific URLs
              },
            })
          );
          
          // Wait for the target site to be created (don't block on this)
          targetSiteOperation.promise().catch((error: unknown) => {
            if (!(error && typeof error === 'object' && 'code' in error && error.code === 6)) { // Ignore ALREADY_EXISTS
              const errorMessage = error instanceof Error ? error.message : String(error);
              console.warn(`[VertexSearchService] Warning: Error adding target site ${cleanUrl}:`, errorMessage);
            }
          });
          
          console.log(`[VertexSearchService] Target site creation initiated for: ${cleanUrl}`);
        } catch (error: unknown) {
          if (error && typeof error === 'object' && 'code' in error && error.code === 6) { // ALREADY_EXISTS
            console.log(`[VertexSearchService] Target site ${url} already exists, skipping...`);
          } else {
            const errorMessage = error instanceof Error ? error.message : JSON.stringify(error, null, 2);
            console.warn(`[VertexSearchService] Warning: Error adding target site ${url}:`, errorMessage);
          }
        }
      }
      
      return dataStoreId;
    } catch (error) {
      console.error('[VertexSearchService] Error creating Data Store with URLs:', error);
      throw new Error(`Failed to create Data Store: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Creates a Data Store for a workspace with advanced website indexing
   */
  async createDataStore(workspaceId: string, domain: string): Promise<string> {
    // Discovery Engine requires dataStoreId to match pattern: [a-z0-9][a-z0-9-_]*
    // Convert domain to valid datastore ID: lowercase, replace dots and invalid chars with hyphens
    const cleanDomain = domain.replace(/^https?:\/\//, '').replace(/\/$/, '').split('/')[0];
    // Sanitize workspaceId for use in datastore ID
    const cleanWorkspaceId = workspaceId
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '-') // Replace any non-alphanumeric with hyphen
      .replace(/-+/g, '-')         // Replace multiple hyphens with single hyphen
      .replace(/^-|-$/g, '');      // Remove leading/trailing hyphens
    // Combine domain and workspaceId: website-name-workspaceid
    const domainPart = cleanDomain
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '-') // Replace any non-alphanumeric with hyphen
      .replace(/-+/g, '-')         // Replace multiple hyphens with single hyphen
      .replace(/^-|-$/g, '');      // Remove leading/trailing hyphens
    const dataStoreId = `${domainPart}-${cleanWorkspaceId}`;
    
    const parent = `projects/${this.projectId}/locations/${this.location}/collections/default_collection`;

    try {
      // Create an Advanced Site Search data store
      try {
        const [operation] = await retryWithBackoff(
          () => this.dataStoreClient.createDataStore({
            parent,
            dataStoreId,
            createAdvancedSiteSearch: true,
            dataStore: {
              name: `${parent}/dataStores/${dataStoreId}`,
              displayName: `${cleanDomain} ${workspaceId}`,
              industryVertical: 'GENERIC' as unknown as protos.google.cloud.discoveryengine.v1beta.IndustryVertical,
              solutionTypes: ['SOLUTION_TYPE_SEARCH'] as unknown as protos.google.cloud.discoveryengine.v1beta.SolutionType[],
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              contentConfig: 'PUBLIC_WEBSITE' as any,
              advancedSiteSearchConfig: {},
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } as any,
          })
        );
        const [dataStore] = await operation.promise();
        console.log(`[VertexSearchService] Created Data Store: ${dataStore.name}`);
      } catch (error: unknown) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 6) { // ALREADY_EXISTS
          console.log(`[VertexSearchService] Data Store ${dataStoreId} already exists, proceeding...`);
        } else {
          throw error;
        }
      }

      // Add the domain to the target sites (include entire domain)
      // Construct the full name manually if we skipped creation, or use the one we have
      const dataStoreName = `${parent}/dataStores/${dataStoreId}`;
      const siteSearchEngine = `${dataStoreName}/siteSearchEngine`;
      
      // Ensure domain is clean for pattern
      const cleanDomain = domain.replace(/^https?:\/\//, '').replace(/\/$/, '');
      // Pattern should not include protocol
      const pattern = `${cleanDomain}/*`; 

      console.log(`[VertexSearchService] Adding target site pattern: ${pattern}`);
      
      // Wait a moment for consistency
      await new Promise(resolve => setTimeout(resolve, 2000));

      try {
        const includeType = protos.google.cloud.discoveryengine.v1.TargetSite.Type.INCLUDE;
        console.log(`[VertexSearchService] Using TargetSite Type: ${includeType}`);

        // createTargetSite returns a long-running operation, but the promise may not resolve properly
        // Since the operation completes successfully (as evidenced by it working after timeout),
        // we'll initiate it and continue without blocking
        const [targetSiteOperation] = await retryWithBackoff(
          () => this.siteSearchClient.createTargetSite({
            parent: siteSearchEngine,
            targetSite: {
              providedUriPattern: pattern,
              type: includeType,
              // exactMatch removed to use default behavior
            },
          })
        );
        
        console.log(`[VertexSearchService] Target site creation initiated for pattern: ${pattern}`);
        
        // Wait for the target site to be created
        await targetSiteOperation.promise();
        console.log(`[VertexSearchService] Target site ${pattern} confirmed added`);

      } catch (error: unknown) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 6) { // ALREADY_EXISTS
          console.log(`[VertexSearchService] Target site ${pattern} already exists, proceeding...`);
        } else {
          // Log warning but don't fail the whole setup if this specific part fails, 
          // The operation is initiated and will complete in the background
          const errorMessage = error instanceof Error ? error.message : JSON.stringify(error, null, 2);
          console.warn(`[VertexSearchService] Warning: Error initiating target site ${pattern}:`, errorMessage);
        }
      }
      
      // Trigger domain verification (sends email to domain owner)
      // await this.triggerDomainVerification(dataStoreId);
      
      return dataStoreId;
    } catch (error) {
      console.error('[VertexSearchService] Error creating Data Store:', error);
      throw new Error(`Failed to create Data Store: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Creates a Search Engine linked to the Data Store
   * 
   * NOTE: This method is NOT called by default in the setup flow.
   * The Data Store alone is sufficient for RAG (grounded content generation).
   * Only use this if you need the search() method for direct search queries.
   */
  async createEngine(workspaceId: string, dataStoreId: string): Promise<string> {
    // Discovery Engine requires engineId to match pattern: [a-z0-9][a-z0-9-_]*
    // Convert to lowercase and replace any invalid characters
    const engineId = `workspace-${workspaceId.toLowerCase()}-engine`;
    const parent = `projects/${this.projectId}/locations/${this.location}/collections/default_collection`;

    try {
      const [operation] = await retryWithBackoff(
        () => this.engineClient.createEngine({
          parent,
          engineId,
          engine: {
            name: `${parent}/engines/${engineId}`,
            displayName: `Workspace ${workspaceId} Engine`,
            solutionType: 'SOLUTION_TYPE_SEARCH',
            searchEngineConfig: {
              searchTier: 'SEARCH_TIER_ENTERPRISE',
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              searchAddOns: ['SEARCH_ADD_ON_LLM'] as any,
            },
            dataStoreIds: [dataStoreId],
          },
        })
      );

      // Wait for operation to complete
      const [engine] = await operation.promise();
      console.log(`[VertexSearchService] Created Engine: ${engine.name}`);
      
      return engineId;
    } catch (error: unknown) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 6) { // ALREADY_EXISTS
        console.log(`[VertexSearchService] Engine ${engineId} already exists, proceeding...`);
        return engineId;
      }
      console.error('[VertexSearchService] Error creating Engine:', error);
      throw new Error(`Failed to create Engine: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Checks verification AND indexing status of a Data Store
   * 
   * Note: Advanced site search datastores don't support fetchDomainVerificationStatus,
   * so we use listTargetSites as a fallback to check verification status.
   * We also check actual indexed documents to determine if pages are ready for grounding.
   */
  async checkVerificationStatus(dataStoreId: string): Promise<{
    verified: boolean;
    status: string;
    needsVerification: string[];
    indexedPagesCount?: number;
    isIndexing?: boolean;
  }> {
    const dataStorePath = `projects/${this.projectId}/locations/${this.location}/collections/default_collection/dataStores/${dataStoreId}`;
    const siteSearchEngine = `${dataStorePath}/siteSearchEngine`;

    try {
      console.log(`[VertexSearchService] Checking verification status for: ${siteSearchEngine}`);
      
      // Try fetchDomainVerificationStatus first (only works for basic site search)
      let verificationResult;
      try {
        const [response] = await retryWithBackoff(
          () => this.siteSearchClient.fetchDomainVerificationStatus({
            siteSearchEngine,
          })
        );

        // fetchDomainVerificationStatus returns an array of target sites directly
        const targetSites = Array.isArray(response) ? response : [];
        console.log(`[VertexSearchService] fetchDomainVerificationStatus succeeded with ${targetSites.length} target sites`);
        verificationResult = this.processTargetSitesVerification(targetSites);
      } catch {
        // fetchDomainVerificationStatus doesn't work for advanced site search datastores
        // Fall back to listing target sites directly
        console.log(`[VertexSearchService] fetchDomainVerificationStatus not supported (likely advanced site search), using listTargetSites fallback`);
        
        const [listResponse] = await retryWithBackoff(
          () => this.siteSearchClient.listTargetSites({
            parent: siteSearchEngine,
            pageSize: 100,
          })
        );

        console.log(`[VertexSearchService] Listed ${listResponse.length || 0} target sites`);
        verificationResult = this.processTargetSitesVerification(listResponse);
      }

      // If verified, also check if pages are actually indexed
      if (verificationResult.verified) {
        try {
          // Get all indexed pages to count them
          const indexedPagesResult = await this.listIndexedPages(dataStoreId, { pageSize: 100 });
          const indexedPagesCount = indexedPagesResult.pages.length;
          
          console.log(`[VertexSearchService] Indexed pages count: ${indexedPagesCount}`);
          
          return {
            ...verificationResult,
            indexedPagesCount, // Return actual count
            isIndexing: indexedPagesCount === 0, // If verified but no pages, it's still indexing
            status: indexedPagesCount > 0 ? 'verified' : 'indexing',
          };
        } catch (indexError) {
          console.warn(`[VertexSearchService] Could not check indexed pages:`, indexError);
          // Return verification result even if we can't check indexed pages
          return {
            ...verificationResult,
            indexedPagesCount: 0,
            isIndexing: true, // Assume indexing if we can't check
          };
        }
      }

      return verificationResult;
    } catch (error) {
      console.error('[VertexSearchService] Error checking verification status:', error);
      throw new Error(`Failed to check verification status: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Helper method to process target sites and determine verification status
   * 
   * Optimization: Since domain verification is done at the domain level (not per-URL),
   * we only need to check unique domains rather than every individual target site.
   */
  private processTargetSitesVerification(targetSites: protos.google.cloud.discoveryengine.v1.ITargetSite[]): {
    verified: boolean;
    status: string;
    needsVerification: string[];
  } {
    if (targetSites.length === 0) {
      return {
        verified: false,
        status: 'unverified',
        needsVerification: [],
      };
    }

    // Group target sites by root domain
    const domainMap = new Map<string, protos.google.cloud.discoveryengine.v1.ITargetSite>();
    
    for (const targetSite of targetSites) {
      const rootDomain = targetSite.rootDomainUri || this.extractRootDomain((targetSite.providedUriPattern || targetSite.generatedUriPattern || '') ?? '');
      
      // Only store the first occurrence of each domain (they all share the same verification status)
      if (!domainMap.has(rootDomain)) {
        domainMap.set(rootDomain, targetSite);
      }
    }

    console.log(`[VertexSearchService] Found ${domainMap.size} unique domain(s) among ${targetSites.length} target sites`);

    // Check verification status for unique domains only
    const needsVerification: string[] = [];
    let allVerified = true;

    domainMap.forEach((targetSite, domain) => {
      const verificationState = targetSite.siteVerificationInfo?.siteVerificationState;
      const stateString = verificationState?.toString() || '';
      
      console.log(`[VertexSearchService] Domain ${domain}: ${stateString}`);

      // VERIFIED or EXEMPTED are considered verified
      // UNVERIFIED or SITE_VERIFICATION_STATE_UNSPECIFIED need verification
      if (stateString !== 'VERIFIED' && stateString !== 'EXEMPTED') {
        allVerified = false;
        needsVerification.push(domain);
      }
    });

    const verified = allVerified;
    const status = verified ? 'verified' : 'unverified';

    console.log(`[VertexSearchService] Verification status: ${status}${needsVerification.length > 0 ? `, needs verification: ${needsVerification.join(', ')}` : ''}`);

    return {
      verified,
      status,
      needsVerification,
    };
  }

  /**
   * Extract root domain from a URL pattern
   */
  private extractRootDomain(urlPattern: string): string {
    // Remove protocol if present
    let domain = urlPattern.replace(/^https?:\/\//, '');
    
    // Remove path and query string
    domain = domain.split('/')[0].split('?')[0];
    
    // Remove port if present
    domain = domain.split(':')[0];
    
    return domain;
  }

  /**
   * Executes a search query
   */
  async search(
    engineId: string,
    query: string,
    options: SearchOptions = {}
  ): Promise<SearchResult[]> {
    const servingConfig = `projects/${this.projectId}/locations/${this.location}/collections/default_collection/engines/${engineId}/servingConfigs/default_config`;

    try {
      const [response] = await retryWithBackoff(
        () => this.searchClient.search({
          servingConfig,
          query,
          pageSize: options.pageSize || 10,
          offset: options.offset || 0,
        })
      );

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const responseData = response as any;
      const results: SearchResult[] = (responseData.results || []).map((result: protos.google.cloud.discoveryengine.v1beta.SearchResponse.ISearchResult) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const structData = result.document?.structData as any;
        return {
          id: result.id || '',
          title: structData?.title || '',
          snippet: structData?.snippet || '',
          uri: structData?.link || '',
        };
      });

      return results;
    } catch (error) {
      console.error('[VertexSearchService] Error executing search:', error);
      throw new Error(`Failed to execute search: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Generates content grounded in the Data Store (RAG)
   * This is the KEY method for creating on-brand content
   */
  async generateGroundedContent(
    dataStoreId: string,
    prompt: string,
    options: {
      model?: string;
      temperature?: number;
      maxOutputTokens?: number;
    } = {}
  ): Promise<GroundedContentResponse> {
    const model = options.model || 'gemini-2.5-flash';
    const dataStorePath = `projects/${this.projectId}/locations/${this.location}/collections/default_collection/dataStores/${dataStoreId}`;

    try {
      const generativeModel = this.vertexAI.getGenerativeModel({
        model,
        generationConfig: {
          temperature: options.temperature ?? 0.7,
          maxOutputTokens: options.maxOutputTokens ?? 2048,
        },
      });

      // Generate content with grounding
      const result = await retryWithBackoff(
        () => generativeModel.generateContent({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          tools: [
            {
              retrieval: {
                vertexAiSearch: {
                  datastore: dataStorePath,
                },
              },
            },
          ],
        })
      );

      const response = result.response;
      const content = response.candidates?.[0]?.content?.parts?.[0]?.text || '';
      
      // Extract grounding metadata
      const groundingMetadata = response.candidates?.[0]?.groundingMetadata;
      
      const groundingChunks: GroundingChunk[] = (groundingMetadata?.groundingChunks || []).map((chunk: { retrievedContext?: { uri?: string; title?: string } }) => ({
        uri: chunk.retrievedContext?.uri || '',
        title: chunk.retrievedContext?.title || '',
      }));

      const groundingSupport: GroundingSupport[] = (groundingMetadata?.groundingSupports || []).map((support: { segment?: { text?: string }; confidenceScore?: number[]; supportChunkIndices?: number[] }) => ({
        segment: support.segment?.text || '',
        segmentText: support.segment?.text || '',
        confidenceScore: support.confidenceScore?.[0] || undefined,
        supportChunkIndices: support.supportChunkIndices || [],
      }));

      return {
        content,
        groundingMetadata: {
          groundingChunks,
          groundingSupport,
          retrievalQueries: groundingMetadata?.retrievalQueries || [],
        },
      };
    } catch (error) {
      console.error('[VertexSearchService] Error generating grounded content:', error);
      throw new Error(`Failed to generate grounded content: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Lists indexed pages from a Data Store
   * Returns pages that are currently indexed in Vertex AI Search
   */
  async listIndexedPages(dataStoreId: string, options: { pageSize?: number; pageToken?: string } = {}): Promise<{
    pages: IndexedPage[];
    nextPageToken?: string;
  }> {
    const parent = `projects/${this.projectId}/locations/${this.location}/collections/default_collection/dataStores/${dataStoreId}/branches/default_branch`;

    try {
      const [response] = await retryWithBackoff(
        () => this.documentClient.listDocuments({
          parent,
          pageSize: options.pageSize || 100,
          pageToken: options.pageToken,
        })
      );

      // The listDocuments API returns an array directly, not an object with a 'documents' property
      const responseData = response as VertexDocument[] | VertexListDocumentsResponse;
      const documents: VertexDocument[] = Array.isArray(responseData) 
        ? responseData 
        : (responseData.documents || []);
      
      const pages: IndexedPage[] = documents.map((doc: VertexDocument) => {
        const structData = doc.structData || {};
        const content = doc.content || {};
        
        return {
          id: doc.name?.split('/').pop() || '',
          uri: content.uri || structData.link || structData.url || '',
          title: structData.title || content.title || '',
          snippet: structData.snippet || structData.description || '',
        };
      }).filter((page: IndexedPage) => page.uri); // Only include pages with URIs

      const responseObj = Array.isArray(responseData) ? {} : responseData;
      return {
        pages,
        nextPageToken: responseObj.nextPageToken,
      };
    } catch (error) {
      console.error('[VertexSearchService] Error listing indexed pages:', error);
      // If the datastore doesn't exist or has no documents, return empty array
      if (error && typeof error === 'object' && 'code' in error && (error.code === 5 || error.code === 3)) {
        return { pages: [] };
      }
      throw new Error(`Failed to list indexed pages: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Deletes a Data Store (for cleanup/testing)
   */
  async deleteDataStore(dataStoreId: string): Promise<void> {
    const name = `projects/${this.projectId}/locations/${this.location}/collections/default_collection/dataStores/${dataStoreId}`;

    try {
      const [operation] = await retryWithBackoff(
        () => this.dataStoreClient.deleteDataStore({ name })
      );
      await operation.promise();
      console.log(`[VertexSearchService] Deleted Data Store: ${name}`);
    } catch (error) {
      console.error('[VertexSearchService] Error deleting Data Store:', error);
      throw new Error(`Failed to delete Data Store: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Deletes an Engine (for cleanup/testing)
   */
  async deleteEngine(engineId: string): Promise<void> {
    const name = `projects/${this.projectId}/locations/${this.location}/collections/default_collection/engines/${engineId}`;

    try {
      const [operation] = await retryWithBackoff(
        () => this.engineClient.deleteEngine({ name })
      );
      await operation.promise();
      console.log(`[VertexSearchService] Deleted Engine: ${name}`);
    } catch (error) {
      console.error('[VertexSearchService] Error deleting Engine:', error);
      throw new Error(`Failed to delete Engine: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }
}

// Export singleton instance
export const vertexSearchService = new VertexSearchService();

