import { 
  SiteSearchEngineServiceClient,
  SearchServiceClient,
  DocumentServiceClient,
  protos 
} from '@google-cloud/discoveryengine';
import { v1 } from '@google-cloud/discoveryengine';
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
  private dataStoreClient: v1.DataStoreServiceClient;
  private engineClient: v1.EngineServiceClient;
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
    
    this.dataStoreClient = new v1.DataStoreServiceClient(clientConfig);
    this.engineClient = new v1.EngineServiceClient(clientConfig);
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
   * Creates a Data Store for a workspace with sitemap-based indexing
   * This is used when users select specific pages during onboarding
   * Uses "Specific URLs from Sitemap and Manually Specified URLs" mode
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

    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'vertex-search-service.ts:109',message:'H1,H2,H3,H4: Entering createDataStoreWithUrls method',data:{workspaceId,domain,cleanDomain,dataStoreId,urlsCount:urls.length,parent},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1,H2,H3,H4'})}).catch(()=>{});
    // #endregion

    try {
      // Create an Advanced Site Search data store with sitemap-only refresh
      // This disables automatic URL discovery and uses only sitemap + manually specified URLs
      try {
        // #region agent log
        const createDataStoreRequest = {
          parent,
          dataStoreId,
          createAdvancedSiteSearch: true,
          dataStore: {
            name: `${parent}/dataStores/${dataStoreId}`,
            displayName: `${cleanDomain} ${workspaceId}`,
            industryVertical: 'GENERIC' as unknown as protos.google.cloud.discoveryengine.v1.IndustryVertical,
            solutionTypes: ['SOLUTION_TYPE_SEARCH'] as unknown as protos.google.cloud.discoveryengine.v1.SolutionType[],
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            contentConfig: 'PUBLIC_WEBSITE' as any,
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            searchTier: 'SEARCH_TIER_ENTERPRISE' as any,
            advancedSiteSearchConfig: {
              // Disable initial indexing and automatic refresh for sitemap-only mode
              disableInitialIndex: true,
              disableAutomaticRefresh: true,
            },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
          } as any,
        };
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'vertex-search-service.ts:134',message:'H1,H2,H3,H5: CreateDataStore request payload with searchTier (createDataStoreWithUrls method)',data:{workspaceId,domain:cleanDomain,dataStoreId,createAdvancedSiteSearch:createDataStoreRequest.createAdvancedSiteSearch,searchTier:createDataStoreRequest.dataStore.searchTier,advancedSiteSearchConfig:createDataStoreRequest.dataStore.advancedSiteSearchConfig,contentConfig:createDataStoreRequest.dataStore.contentConfig,fullRequestSerialized:JSON.stringify(createDataStoreRequest)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1,H2,H3,H5'})}).catch(()=>{});
        // #endregion
        
        const [operation] = await retryWithBackoff(
          () => this.dataStoreClient.createDataStore(createDataStoreRequest)
        );
        const [dataStore] = await operation.promise();
        
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'vertex-search-service.ts:155',message:'H1,H2,H3,H4: CreateDataStore response (createDataStoreWithUrls method)',data:{dataStoreName:dataStore.name,advancedSiteSearchConfig:dataStore.advancedSiteSearchConfig,contentConfig:dataStore.contentConfig,fullResponseSerialized:JSON.stringify(dataStore)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1,H2,H3,H4'})}).catch(()=>{});
        // #endregion
        console.log(`[VertexSearchService] Created Data Store with sitemap-only mode: ${dataStore.name}`);
        
        // #region agent log
        // Verify the datastore configuration by fetching it back
        try {
          const dataStorePath = `${parent}/dataStores/${dataStoreId}`;
          const [fetchedDataStore] = await this.dataStoreClient.getDataStore({ name: dataStorePath });
          fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'vertex-search-service.ts:171',message:'H4: Fetched datastore after creation to verify config',data:{dataStoreName:fetchedDataStore.name,advancedSiteSearchConfig:fetchedDataStore.advancedSiteSearchConfig,contentConfig:fetchedDataStore.contentConfig,fullFetchedSerialized:JSON.stringify(fetchedDataStore)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H4'})}).catch(()=>{});
        } catch (fetchError) {
          fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'vertex-search-service.ts:171',message:'H4: Error fetching datastore after creation',data:{error:fetchError instanceof Error ? fetchError.message : String(fetchError)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H4'})}).catch(()=>{});
        }
        // #endregion
      } catch (error: unknown) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 6) { // ALREADY_EXISTS
          console.log(`[VertexSearchService] Data Store ${dataStoreId} already exists, proceeding...`);
        } else {
          throw error;
        }
      }

      // First, add the sitemap.xml if it exists
      const dataStoreName = `${parent}/dataStores/${dataStoreId}`;
      const siteSearchEngine = `${dataStoreName}/siteSearchEngine`;
      
      // Wait a moment for consistency
      await new Promise(resolve => setTimeout(resolve, 2000));

      // Try to submit the sitemap
      try {
        // Construct sitemap URL (assuming standard location)
        const sitemapUri = `https://${cleanDomain}/sitemap.xml`;
        console.log(`[VertexSearchService] Submitting sitemap: ${sitemapUri}`);
        
        // Submit sitemap using sitemaps.create API
        // Note: This API endpoint may vary based on the client library version
        // For v1, we use the SiteSearchEngineServiceClient
        const sitemapRequest = {
          parent: siteSearchEngine,
          sitemap: {
            uri: sitemapUri,
          },
        };
        
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const sitemapOperation = await (this.siteSearchClient as any).createSitemap(sitemapRequest);
        
        if (sitemapOperation && typeof sitemapOperation.promise === 'function') {
          await sitemapOperation.promise();
          console.log(`[VertexSearchService] Sitemap ${sitemapUri} submitted successfully`);
        } else {
          console.log(`[VertexSearchService] Sitemap ${sitemapUri} submission initiated`);
        }
      } catch (sitemapError: unknown) {
        // Log warning but don't fail the entire operation
        const errorMessage = sitemapError instanceof Error ? sitemapError.message : String(sitemapError);
        console.warn(`[VertexSearchService] Warning: Could not submit sitemap automatically:`, errorMessage);
        console.warn(`[VertexSearchService] You may need to manually submit sitemap via GCP Console`);
      }
      
      // Add each selected URL as a target site (in addition to sitemap)
      console.log(`[VertexSearchService] Adding ${urls.length} specific target site URLs`);
      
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
   * Creates a Data Store for a workspace with sitemap-based indexing
   * Uses "Specific URLs from Sitemap and Manually Specified URLs" mode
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

    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'vertex-search-service.ts:255',message:'H1,H2,H3,H4: Entering createDataStore method',data:{workspaceId,domain,cleanDomain,dataStoreId,parent},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1,H2,H3,H4'})}).catch(()=>{});
    // #endregion

    try {
      // Create an Advanced Site Search data store with sitemap-only refresh
      // This disables automatic URL discovery and uses only sitemap + manually specified URLs
      try {
        // #region agent log
        const createDataStoreRequest = {
          parent,
          dataStoreId,
          createAdvancedSiteSearch: true,
          dataStore: {
            name: `${parent}/dataStores/${dataStoreId}`,
            displayName: `${cleanDomain} ${workspaceId}`,
            industryVertical: 'GENERIC' as unknown as protos.google.cloud.discoveryengine.v1.IndustryVertical,
            solutionTypes: ['SOLUTION_TYPE_SEARCH'] as unknown as protos.google.cloud.discoveryengine.v1.SolutionType[],
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            contentConfig: 'PUBLIC_WEBSITE' as any,
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            searchTier: 'SEARCH_TIER_ENTERPRISE' as any,
            advancedSiteSearchConfig: {
              // Disable initial indexing and automatic refresh for sitemap-only mode
              disableInitialIndex: true,
              disableAutomaticRefresh: true,
            },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
          } as any,
        };
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'vertex-search-service.ts:280',message:'H1,H2,H3,H5: CreateDataStore request payload with searchTier (createDataStore method)',data:{workspaceId,domain:cleanDomain,dataStoreId,createAdvancedSiteSearch:createDataStoreRequest.createAdvancedSiteSearch,searchTier:createDataStoreRequest.dataStore.searchTier,advancedSiteSearchConfig:createDataStoreRequest.dataStore.advancedSiteSearchConfig,contentConfig:createDataStoreRequest.dataStore.contentConfig,fullRequestSerialized:JSON.stringify(createDataStoreRequest)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1,H2,H3,H5'})}).catch(()=>{});
        // #endregion
        
        const [operation] = await retryWithBackoff(
          () => this.dataStoreClient.createDataStore(createDataStoreRequest)
        );
        const [dataStore] = await operation.promise();
        
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'vertex-search-service.ts:301',message:'H1,H2,H3,H4: CreateDataStore response (createDataStore method)',data:{dataStoreName:dataStore.name,advancedSiteSearchConfig:dataStore.advancedSiteSearchConfig,contentConfig:dataStore.contentConfig,fullResponseSerialized:JSON.stringify(dataStore)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1,H2,H3,H4'})}).catch(()=>{});
        // #endregion
        console.log(`[VertexSearchService] Created Data Store with sitemap-only mode: ${dataStore.name}`);
        
        // #region agent log
        // Verify the datastore configuration by fetching it back
        try {
          const dataStorePath = `${parent}/dataStores/${dataStoreId}`;
          const [fetchedDataStore] = await this.dataStoreClient.getDataStore({ name: dataStorePath });
          fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'vertex-search-service.ts:317',message:'H4: Fetched datastore after creation to verify config (createDataStore method)',data:{dataStoreName:fetchedDataStore.name,advancedSiteSearchConfig:fetchedDataStore.advancedSiteSearchConfig,contentConfig:fetchedDataStore.contentConfig,fullFetchedSerialized:JSON.stringify(fetchedDataStore)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H4'})}).catch(()=>{});
        } catch (fetchError) {
          fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'vertex-search-service.ts:317',message:'H4: Error fetching datastore after creation',data:{error:fetchError instanceof Error ? fetchError.message : String(fetchError)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H4'})}).catch(()=>{});
        }
        // #endregion
      } catch (error: unknown) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 6) { // ALREADY_EXISTS
          console.log(`[VertexSearchService] Data Store ${dataStoreId} already exists, proceeding...`);
        } else {
          throw error;
        }
      }

      // Construct the full name manually if we skipped creation, or use the one we have
      const dataStoreName = `${parent}/dataStores/${dataStoreId}`;
      const siteSearchEngine = `${dataStoreName}/siteSearchEngine`;
      
      // Wait a moment for consistency
      await new Promise(resolve => setTimeout(resolve, 2000));

      // First, try to submit the sitemap
      try {
        // Construct sitemap URL (assuming standard location)
        const sitemapUri = `https://${cleanDomain}/sitemap.xml`;
        console.log(`[VertexSearchService] Submitting sitemap: ${sitemapUri}`);
        
        // Submit sitemap using sitemaps.create API
        const sitemapRequest = {
          parent: siteSearchEngine,
          sitemap: {
            uri: sitemapUri,
          },
        };
        
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const sitemapOperation = await (this.siteSearchClient as any).createSitemap(sitemapRequest);
        
        if (sitemapOperation && typeof sitemapOperation.promise === 'function') {
          await sitemapOperation.promise();
          console.log(`[VertexSearchService] Sitemap ${sitemapUri} submitted successfully`);
        } else {
          console.log(`[VertexSearchService] Sitemap ${sitemapUri} submission initiated`);
        }
      } catch (sitemapError: unknown) {
        // Log warning but don't fail the entire operation
        const errorMessage = sitemapError instanceof Error ? sitemapError.message : String(sitemapError);
        console.warn(`[VertexSearchService] Warning: Could not submit sitemap automatically:`, errorMessage);
        console.warn(`[VertexSearchService] You may need to manually submit sitemap via GCP Console`);
      }
      
      // Add the domain to the target sites (include entire domain)
      // Ensure domain is clean for pattern
      const pattern = `${cleanDomain}/*`; 

      console.log(`[VertexSearchService] Adding target site pattern: ${pattern}`);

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
   * List all target sites (URL patterns) for a datastore
   * Returns data directly from GCP
   */
  async listTargetSites(dataStoreId: string): Promise<{
    uriPattern: string;
    type: 'INCLUDE' | 'EXCLUDE';
    exactMatch: boolean;
    generatedUriPattern?: string;
    siteVerificationState?: string;
    indexingStatus?: string;
    updateTime?: string;
  }[]> {
    const dataStorePath = `projects/${this.projectId}/locations/${this.location}/collections/default_collection/dataStores/${dataStoreId}`;
    const siteSearchEngine = `${dataStorePath}/siteSearchEngine`;

    try {
      console.log(`[VertexSearchService] Listing target sites for: ${siteSearchEngine}`);
      
      const [response] = await retryWithBackoff(
        () => this.siteSearchClient.listTargetSites({
          parent: siteSearchEngine,
          pageSize: 100,
        })
      );

      const targetSites = response || [];
      console.log(`[VertexSearchService] Found ${targetSites.length} target sites`);

      return targetSites.map((site) => ({
        uriPattern: site.providedUriPattern || site.generatedUriPattern || '',
        type: site.type === 'EXCLUDE' ? 'EXCLUDE' : 'INCLUDE',
        exactMatch: site.exactMatch || false,
        generatedUriPattern: site.generatedUriPattern || undefined,
        siteVerificationState: site.siteVerificationInfo?.siteVerificationState?.toString(),
        indexingStatus: site.indexingStatus?.toString(),
        updateTime: site.updateTime?.seconds ? new Date(Number(site.updateTime.seconds) * 1000).toISOString() : undefined,
      }));
    } catch (error) {
      console.error('[VertexSearchService] Error listing target sites:', error);
      throw new Error(`Failed to list target sites: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Add a target site (URL pattern) to a datastore
   */
  async addTargetSite(
    dataStoreId: string,
    uriPattern: string,
    type: 'INCLUDE' | 'EXCLUDE' = 'INCLUDE'
  ): Promise<void> {
    const dataStorePath = `projects/${this.projectId}/locations/${this.location}/collections/default_collection/dataStores/${dataStoreId}`;
    const siteSearchEngine = `${dataStorePath}/siteSearchEngine`;

    try {
      console.log(`[VertexSearchService] Adding target site: ${uriPattern} (${type})`);
      
      // Remove protocol from URL if present (GCP requirement)
      const cleanUrl = uriPattern.replace(/^https?:\/\//, '');

      await retryWithBackoff(
        () => this.siteSearchClient.createTargetSite({
          parent: siteSearchEngine,
          targetSite: {
            providedUriPattern: cleanUrl,
            type: type,
            exactMatch: true, // Use exact match for precise control
          },
        })
      );

      console.log(`[VertexSearchService] Target site added successfully`);
    } catch (error) {
      console.error('[VertexSearchService] Error adding target site:', error);
      throw new Error(`Failed to add target site: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Delete a target site (URL pattern) from a datastore
   */
  async deleteTargetSite(dataStoreId: string, uriPattern: string): Promise<void> {
    const dataStorePath = `projects/${this.projectId}/locations/${this.location}/collections/default_collection/dataStores/${dataStoreId}`;
    const siteSearchEngine = `${dataStorePath}/siteSearchEngine`;

    try {
      console.log(`[VertexSearchService] Deleting target site: ${uriPattern}`);
      
      // First, list all target sites to find the exact name
      const [response] = await retryWithBackoff(
        () => this.siteSearchClient.listTargetSites({
          parent: siteSearchEngine,
          pageSize: 100,
        })
      );

      const targetSites = response || [];
      const targetSite = targetSites.find(
        (site) => 
          site.providedUriPattern === uriPattern || 
          site.generatedUriPattern === uriPattern
      );

      if (!targetSite || !targetSite.name) {
        throw new Error(`Target site not found: ${uriPattern}`);
      }

      // Delete using the full resource name
      await retryWithBackoff(
        () => this.siteSearchClient.deleteTargetSite({
          name: targetSite.name,
        })
      );

      console.log(`[VertexSearchService] Target site deleted successfully`);
    } catch (error) {
      console.error('[VertexSearchService] Error deleting target site:', error);
      throw new Error(`Failed to delete target site: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * List sitemaps for a datastore
   * Fetches sitemaps directly from GCP using the proper API
   */
  async listSitemaps(dataStoreId: string): Promise<{ uri: string }[]> {
    const dataStorePath = `projects/${this.projectId}/locations/${this.location}/collections/default_collection/dataStores/${dataStoreId}`;
    const siteSearchEngine = `${dataStorePath}/siteSearchEngine`;

    try {
      console.log(`[VertexSearchService] Listing sitemaps for: ${siteSearchEngine}`);
      
      // Try to use the proper listSitemaps API
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const siteSearchClientAny = this.siteSearchClient as any;
        const response = await retryWithBackoff(
          async () => {
            const [result] = await siteSearchClientAny.listSitemaps({
              parent: siteSearchEngine,
              pageSize: 100,
            });
            return result;
          }
        );

        console.log(`[VertexSearchService] Raw listSitemaps response:`, JSON.stringify(response, null, 2));

        // Handle different possible response structures
        let sitemapsList = [];
        if (Array.isArray(response)) {
          sitemapsList = response;
        } else if (response && Array.isArray(response.sitemaps)) {
          sitemapsList = response.sitemaps;
        } else if (response) {
          // Response might be a single sitemap object
          sitemapsList = [response];
        }

        const sitemaps = sitemapsList
          .map((sitemap: { uri?: string; sitemap?: { uri?: string } }) => ({
            uri: sitemap.uri || sitemap.sitemap?.uri || '',
          }))
          .filter((s: { uri: string }) => s.uri);

        console.log(`[VertexSearchService] Found ${sitemaps.length} sitemap(s) via API`);
        return sitemaps;
      } catch (apiError) {
        // Log detailed error
        console.error(`[VertexSearchService] listSitemaps API error:`, apiError);
        console.log(`[VertexSearchService] Falling back to target site filtering`);
        
        const targetSites = await this.listTargetSites(dataStoreId);
        
        // Filter for sitemap-like URLs
        const sitemaps = targetSites
          .filter((site) => 
            site.uriPattern.includes('sitemap') || 
            site.uriPattern.endsWith('.xml')
          )
          .map((site) => ({
            uri: site.uriPattern.startsWith('http') 
              ? site.uriPattern 
              : `https://${site.uriPattern}`,
          }));

        console.log(`[VertexSearchService] Found ${sitemaps.length} sitemap(s) via fallback`);
        return sitemaps;
      }
    } catch (error) {
      console.error('[VertexSearchService] Error listing sitemaps:', error);
      throw new Error(`Failed to list sitemaps: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Add a sitemap URL to a datastore
   * Uses GCP's proper sitemap submission API to fetch and index sitemap contents
   */
  async addSitemap(dataStoreId: string, sitemapUrl: string): Promise<void> {
    const dataStorePath = `projects/${this.projectId}/locations/${this.location}/collections/default_collection/dataStores/${dataStoreId}`;
    const siteSearchEngine = `${dataStorePath}/siteSearchEngine`;

    try {
      console.log(`[VertexSearchService] Submitting sitemap to GCP: ${sitemapUrl}`);
      
      // Use the proper GCP sitemap submission API
      const sitemapRequest = {
        parent: siteSearchEngine,
        sitemap: {
          uri: sitemapUrl, // GCP accepts full URL with protocol for sitemaps
        },
      };
      
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sitemapOperation = await (this.siteSearchClient as any).createSitemap(sitemapRequest);
      
      // Wait for the operation to complete
      if (sitemapOperation && typeof sitemapOperation.promise === 'function') {
        await sitemapOperation.promise();
        console.log(`[VertexSearchService] Sitemap ${sitemapUrl} submitted and will be processed by GCP`);
      } else {
        console.log(`[VertexSearchService] Sitemap ${sitemapUrl} submission initiated`);
      }
      
      console.log(`[VertexSearchService] Sitemap added successfully - GCP will fetch and index URLs from sitemap`);
    } catch (error) {
      console.error('[VertexSearchService] Error adding sitemap:', error);
      throw new Error(`Failed to add sitemap: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Delete a sitemap from a datastore
   * Uses GCP's proper sitemap deletion API
   */
  async deleteSitemap(dataStoreId: string, sitemapUrl: string): Promise<void> {
    const dataStorePath = `projects/${this.projectId}/locations/${this.location}/collections/default_collection/dataStores/${dataStoreId}`;
    const siteSearchEngine = `${dataStorePath}/siteSearchEngine`;

    try {
      console.log(`[VertexSearchService] Deleting sitemap: ${sitemapUrl}`);
      
      // First, list all sitemaps to find the exact resource name
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const [response] = await (this.siteSearchClient as any).listSitemaps({
        parent: siteSearchEngine,
        pageSize: 100,
      });

      const sitemaps = response || [];
      const sitemap = sitemaps.find(
        (s: { uri?: string; name?: string }) => s.uri === sitemapUrl
      );

      if (!sitemap || !sitemap.name) {
        throw new Error(`Sitemap not found: ${sitemapUrl}`);
      }

      // Delete using the full resource name
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (this.siteSearchClient as any).deleteSitemap({
        name: sitemap.name,
      });

      console.log(`[VertexSearchService] Sitemap deleted successfully`);
    } catch (error) {
      console.error('[VertexSearchService] Error deleting sitemap:', error);
      // If proper API fails, try fallback to target site deletion
      console.log(`[VertexSearchService] Attempting fallback deletion via target site`);
      try {
        const cleanUrl = sitemapUrl.replace(/^https?:\/\//, '');
        await this.deleteTargetSite(dataStoreId, cleanUrl);
        console.log(`[VertexSearchService] Sitemap deleted successfully via fallback`);
      } catch {
        // Error already logged above
        throw new Error(`Failed to delete sitemap: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    }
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
      const results: SearchResult[] = (responseData.results || []).map((result: protos.google.cloud.discoveryengine.v1.SearchResponse.ISearchResult) => {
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
   * Get datastore statistics (size and document count)
   */
  async getDatastoreStats(dataStoreId: string): Promise<{
    documentCount: number;
    datastoreSize?: string;
  }> {
    try {
      console.log(`[VertexSearchService] Getting stats for datastore: ${dataStoreId}`);
      
      // Get document count by listing all documents
      const { pages } = await this.listIndexedPages(dataStoreId, { pageSize: 1000 });
      const documentCount = pages.length;
      
      console.log(`[VertexSearchService] Datastore has ${documentCount} documents`);
      
      // Note: Datastore size information is not directly available via the API
      // We can estimate it, but exact size would require summing document sizes
      return {
        documentCount,
        datastoreSize: undefined, // GCP doesn't provide this via API
      };
    } catch (error) {
      console.error('[VertexSearchService] Error getting datastore stats:', error);
      return {
        documentCount: 0,
        datastoreSize: undefined,
      };
    }
  }

  /**
   * Check if URLs are indexed in the datastore
   * Returns the indexing status for each URL
   */
  async checkUrlsIndexingStatus(dataStoreId: string, urls: string[]): Promise<{
    url: string;
    status: 'indexed' | 'not_in_index' | 'error';
    lastRefreshed?: string;
    indexingStatus?: string;
  }[]> {
    try {
      console.log(`[VertexSearchService] Checking indexing status for ${urls.length} URL(s)`);
      
      // Get all indexed pages
      const { pages } = await this.listIndexedPages(dataStoreId, { pageSize: 1000 });
      
      // Create a set of indexed URIs for faster lookup
      const indexedUris = new Set(pages.map(page => page.uri));
      
      // Check each URL
      const results = urls.map(url => {
        const isIndexed = indexedUris.has(url);
        
        return {
          url,
          status: isIndexed ? 'indexed' as const : 'not_in_index' as const,
          lastRefreshed: isIndexed ? new Date().toISOString() : undefined,
          indexingStatus: isIndexed ? 'INDEXED' : 'NOT_INDEXED',
        };
      });
      
      console.log(`[VertexSearchService] Status check complete: ${results.filter(r => r.status === 'indexed').length} indexed, ${results.filter(r => r.status === 'not_in_index').length} not indexed`);
      
      return results;
    } catch (error) {
      console.error('[VertexSearchService] Error checking URL indexing status:', error);
      
      // Return error status for all URLs if check fails
      return urls.map(url => ({
        url,
        status: 'error' as const,
        indexingStatus: 'ERROR',
      }));
    }
  }

  /**
   * Trigger re-crawling of specific URLs
   * This will purge the URLs from the index and re-add them for indexing
   */
  async recrawlUrls(dataStoreId: string, urls: string[]): Promise<void> {
    const dataStorePath = `projects/${this.projectId}/locations/${this.location}/collections/default_collection/dataStores/${dataStoreId}`;
    const siteSearchEngine = `${dataStorePath}/siteSearchEngine`;

    try {
      console.log(`[VertexSearchService] Re-crawling ${urls.length} URL(s)`);
      
      // Try to use the recrawlUris API if available
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const [operation] = await (this.siteSearchClient as any).recrawlUris({
          siteSearchEngine,
          uris: urls,
        });
        
        if (operation && typeof operation.promise === 'function') {
          await operation.promise();
          console.log(`[VertexSearchService] Re-crawl initiated successfully for ${urls.length} URL(s)`);
        } else {
          console.log(`[VertexSearchService] Re-crawl request sent for ${urls.length} URL(s)`);
        }
        return;
      } catch {
        console.log(`[VertexSearchService] recrawlUris API not available, using fallback method`);
        
        // Fallback: Add URLs as target sites with exact match to trigger indexing
        for (const url of urls) {
          try {
            // Remove protocol if present
            const cleanUrl = url.replace(/^https?:\/\//, '');
            
            // Delete existing target site if it exists
            try {
              await this.deleteTargetSite(dataStoreId, cleanUrl);
              console.log(`[VertexSearchService] Deleted existing target site: ${cleanUrl}`);
            } catch {
              // Ignore error if target site doesn't exist
            }
            
            // Re-add as target site to trigger re-indexing
            await this.addTargetSite(dataStoreId, cleanUrl, 'INCLUDE');
            console.log(`[VertexSearchService] Re-added target site for re-indexing: ${cleanUrl}`);
          } catch (error) {
            console.error(`[VertexSearchService] Error re-crawling ${url}:`, error);
          }
        }
        
        console.log(`[VertexSearchService] Re-crawl fallback completed for ${urls.length} URL(s)`);
      }
    } catch (error) {
      console.error('[VertexSearchService] Error re-crawling URLs:', error);
      throw new Error(`Failed to re-crawl URLs: ${error instanceof Error ? error.message : 'Unknown error'}`);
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

