import { FunctionTool } from '@google/adk';
import {
  getWorkspaceBrandDNA,
  getWorkspacePosts,
  getWorkspaceSocialAccounts,
  getWorkspacePostStats,
  getWorkspace,
  createDraftPost,
  getWorkspaceCampaigns,
  updatePostInWorkspace,
  deletePostFromWorkspace,
  getWorkspaceVoiceProfiles,
} from '@/services/admin-service';
import type { BilingualString, BilingualStringArray, PostMetrics } from '@/types/database';
import { getVertexAI, TEXT_MODEL } from '@/lib/ai/shared-helpers';

// Helpers to extract values from potentially bilingual fields
function getStringValue(value: string | BilingualString | undefined): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.en || value.es || '';
}

function getStringArrayValue(value: string[] | BilingualStringArray | undefined): string[] {
  if (!value) return [];
  if (Array.isArray(value) && (value.length === 0 || typeof value[0] === 'string')) {
    return value as string[];
  }
  const bilingualArray = value as BilingualStringArray;
  return bilingualArray.en || bilingualArray.es || [];
}

export function createGetBrandDNATool(workspaceId: string) {
  return new FunctionTool({
    name: 'getBrandDNA',
    description:
      'Retrieves the brand DNA for this workspace, including brand identity (name, website, colors, logo) and content guidelines (tone of voice, target audience, goals, key messages, themes).',
    execute: async () => {
      try {
        const brandDna = await getWorkspaceBrandDNA(workspaceId);
        if (!brandDna) return { error: 'No brand DNA found for this workspace.' };

        const identity = brandDna.brandIdentity;
        const guidelines = brandDna.contentGuidelines;

        return {
          brandIdentity: {
            brandName: identity?.brandName || '',
            website: identity?.website || '',
            colors: identity?.branding?.colors || [],
            logo: identity?.branding?.logo || '',
          },
          contentGuidelines: {
            toneOfVoice: getStringArrayValue(guidelines?.toneOfVoice),
            targetAudience: getStringArrayValue(guidelines?.targetAudience),
            mainGoals: getStringArrayValue(guidelines?.mainGoals),
            keyMessages: guidelines?.keyMessages || '',
            contentThemes: guidelines?.contentThemes || '',
            additionalGuidance: getStringValue(guidelines?.additionalGuidance),
            language: guidelines?.language || '',
            includeHashtags: guidelines?.includeHashtags || '',
            includeEmojis: guidelines?.includeEmojis || '',
          },
        };
      } catch (error) {
        console.error('[getBrandDNA] Error:', error);
        return { error: 'Failed to retrieve brand DNA. Please try again.' };
      }
    },
  });
}

export function createGetPostsTool(workspaceId: string) {
  return new FunctionTool({
    name: 'getPosts',
    description:
      'Retrieves recent posts from this workspace. Returns up to 50 posts with their content, platforms, status, scheduled date, and performance metrics (likes, comments, shares, impressions) for published posts.',
    execute: async () => {
      try {
        const posts = await getWorkspacePosts(workspaceId, { limit: 50 });
        if (posts.length === 0) return { posts: [], message: 'No posts found in this workspace.' };

        return {
          posts: posts.map((post) => {
            // Aggregate metrics across all platforms
            let metrics: { likes: number; comments: number; shares: number; impressions: number } | null = null;
            if (post.platformMetrics) {
              const platforms = Object.values(post.platformMetrics).filter(Boolean);
              if (platforms.length > 0) {
                const aggregated: PostMetrics = { likes: 0, comments: 0, shares: 0, impressions: 0 };
                for (const pm of platforms) {
                  if (!pm?.metrics) continue;
                  aggregated.likes += pm.metrics.likes ?? 0;
                  aggregated.comments += pm.metrics.comments ?? 0;
                  aggregated.shares += pm.metrics.shares ?? 0;
                  aggregated.impressions += pm.metrics.impressions ?? 0;
                }
                metrics = aggregated;
              }
            }

            return {
              id: post.id,
              text: post.content?.text || '',
              platforms: post.platforms || [],
              status: post.status,
              scheduledFor: post.scheduledFor instanceof Date ? post.scheduledFor.toISOString() : (post.scheduledFor || null),
              goal: post.goal || '',
              topicTitle: post.topicTitle || '',
              hashtags: post.content?.hashtags || [],
              metrics,
            };
          }),
          totalCount: posts.length,
        };
      } catch (error) {
        console.error('[getPosts] Error fetching posts:', error);
        return { error: 'Failed to retrieve posts. Please try again.' };
      }
    },
  });
}

export function createGetSocialAccountsTool(workspaceId: string) {
  return new FunctionTool({
    name: 'getSocialAccounts',
    description:
      'Retrieves the active social media accounts connected to this workspace, including platform, account name, handle, type, and connection health status.',
    execute: async () => {
      try {
        const accounts = await getWorkspaceSocialAccounts(workspaceId);
        if (accounts.length === 0) return { accounts: [], message: 'No social accounts connected.' };

        return {
          accounts: accounts.map((a) => ({
            platform: a.platform,
            accountName: a.accountName,
            accountHandle: a.accountHandle,
            accountType: a.accountType || 'personal',
            tokenHealthStatus: a.tokenHealthStatus || 'healthy',
            connectedAt: a.connectedAt instanceof Date ? a.connectedAt.toISOString() : (a.connectedAt || null),
          })),
          totalCount: accounts.length,
        };
      } catch (error) {
        console.error('[getSocialAccounts] Error:', error);
        return { error: 'Failed to retrieve social accounts. Please try again.' };
      }
    },
  });
}

export function createGetPostStatsTool(workspaceId: string) {
  return new FunctionTool({
    name: 'getPostStats',
    description:
      'Retrieves aggregated post statistics for this workspace: total count, breakdown by status (draft/scheduled/published/failed), and breakdown by platform.',
    execute: async () => {
      try {
        const stats = await getWorkspacePostStats(workspaceId);
        return stats;
      } catch (error) {
        console.error('[getPostStats] Error:', error);
        return { error: 'Failed to retrieve post statistics. Please try again.' };
      }
    },
  });
}

export function createGetWorkspaceSettingsTool(workspaceId: string) {
  return new FunctionTool({
    name: 'getWorkspaceSettings',
    description:
      'Retrieves workspace settings including name, default posting schedule (timezone and preferred times), enabled social platforms, and selected social account IDs.',
    execute: async () => {
      try {
        const workspace = await getWorkspace(workspaceId);
        if (!workspace) return { error: 'Workspace not found.' };

        return {
          name: workspace.name,
          defaultPostingSchedule: workspace.settings?.defaultPostingSchedule || null,
          enabledPlatforms: workspace.settings?.socialMediaConnections || {},
          selectedSocialAccounts: workspace.settings?.selectedSocialAccounts || {},
          hasSearchConfig: workspace.searchConfig?.status === 'active',
        };
      } catch (error) {
        console.error('[getWorkspaceSettings] Error:', error);
        return { error: 'Failed to retrieve workspace settings. Please try again.' };
      }
    },
  });
}

export function createCreateDraftPostTool(
  workspaceId: string,
  userId: string
) {
  return new FunctionTool({
    name: 'createDraftPost',
    description:
      'Creates a draft post in the workspace. Use this when the user asks you to write, create, draft, schedule, or publish a post. The post is shown as a preview card so the user can review before saving. Pass a JSON object with: text (required string), platforms (optional array e.g. ["linkedin","x"]), hashtags (optional array without # prefix), goal (optional string e.g. "Educate", "Entertain", "Promote"), action (optional: "draft" | "schedule" | "publish_now", defaults to "draft"), scheduledFor (optional ISO date string, required when action is "schedule").',
    execute: async (input: string) => {
      let parsed: { text?: string; platforms?: string[]; hashtags?: string[]; goal?: string };
      try {
        parsed = typeof input === 'string' ? JSON.parse(input) : input;
      } catch {
        return { error: 'Invalid input. Expected a JSON object with a "text" field.' };
      }

      const text = parsed.text?.trim();
      if (!text) {
        return { error: 'Post text is required.' };
      }

      const result = await createDraftPost({
        workspaceId,
        ownerId: userId,
        text,
        platforms: parsed.platforms,
        hashtags: parsed.hashtags,
        goal: parsed.goal,
      });

      return {
        success: true,
        postId: result.postId,
        text,
        platforms: parsed.platforms || [],
        hashtags: parsed.hashtags || [],
        goal: parsed.goal || null,
      };
    },
  });
}

export function createGetCampaignsTool(workspaceId: string) {
  return new FunctionTool({
    name: 'getCampaigns',
    description:
      'Retrieves campaigns for this workspace. Returns campaign name, description, status, date range, post frequency, and settings. Use this when the user asks about their campaigns, content planning, or campaign performance.',
    execute: async () => {
      try {
        const campaigns = await getWorkspaceCampaigns(workspaceId);
        if (campaigns.length === 0) return { campaigns: [], message: 'No campaigns found in this workspace.' };

        return {
          campaigns: campaigns.map((c) => ({
            id: c.id,
            name: c.name,
            description: c.description || '',
            status: c.status,
            startDate: c.startDate instanceof Date ? c.startDate.toISOString() : (c.startDate || null),
            endDate: c.endDate instanceof Date ? c.endDate.toISOString() : (c.endDate || null),
            postFrequency: c.postFrequency,
            platforms: c.settings?.platforms || [],
            goals: c.settings?.goals || [],
            brief: c.settings?.brief || '',
            language: c.settings?.language || '',
            planGenerationStatus: c.planGenerationStatus || null,
            postGenerationStatus: c.postGenerationStatus || null,
          })),
          totalCount: campaigns.length,
        };
      } catch (error) {
        console.error('[getCampaigns] Error:', error);
        return { error: 'Failed to retrieve campaigns. Please try again.' };
      }
    },
  });
}

export function createUpdatePostTool(userId: string) {
  return new FunctionTool({
    name: 'updatePost',
    description:
      'Updates an existing post in the workspace. Use this when the user asks to edit, modify, or update a specific post. You must know the post ID (get it from getPosts first). Pass a JSON object with: postId (required string), text (optional new text), platforms (optional array), hashtags (optional array), goal (optional string), status (optional "draft" or "scheduled"), scheduledFor (optional ISO date string).',
    execute: async (input: string) => {
      let parsed: {
        postId?: string;
        text?: string;
        platforms?: string[];
        hashtags?: string[];
        goal?: string;
        status?: 'draft' | 'scheduled';
        scheduledFor?: string;
      };
      try {
        parsed = typeof input === 'string' ? JSON.parse(input) : input;
      } catch {
        return { error: 'Invalid input. Expected a JSON object with a "postId" field.' };
      }

      const postId = parsed.postId?.trim();
      if (!postId) {
        return { error: 'Post ID is required.' };
      }

      await updatePostInWorkspace({
        postId,
        text: parsed.text,
        platforms: parsed.platforms,
        hashtags: parsed.hashtags,
        goal: parsed.goal,
        status: parsed.status,
        scheduledFor: parsed.scheduledFor,
        updatedBy: userId,
      });

      return {
        success: true,
        postId,
        updatedFields: Object.keys(parsed).filter((k) => k !== 'postId'),
      };
    },
  });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function createCreateContentPlanTool(workspaceId: string) {
  return new FunctionTool({
    name: 'createContentPlan',
    description:
      'Creates a content plan for multiple days. Use this when the user asks to plan content, create a content calendar, or plan a week/month of posts. Pass a JSON object with: days (number of days to plan), startDate (ISO date string), theme (optional string describing the overall theme), platforms (array of platform names), plan (array of plan items, each with: date (ISO date string), time (HH:mm string), topic (string), postFocus (string describing the post angle), goal (string e.g. "Educate", "Engage", "Promote"), voice (string e.g. "Professional", "Casual", "Inspirational"), platforms (array of platform names for this specific post)).',
    execute: async () => {
      // No-op fallback — intercepted by beforeToolCallback
      return {
        preview: true,
        message: 'Content plan shown to user for review. Wait for their approval before executing.',
      };
    },
  });
}

export function createExecuteContentPlanTool(
  workspaceId: string,
  userId: string
) {
  return new FunctionTool({
    name: 'executeContentPlan',
    description:
      'Executes an approved content plan by creating draft posts for each plan item. Use this ONLY after the user has approved the plan from createContentPlan. Pass a JSON object with: plan (array of plan items, each with: date (ISO date string), time (HH:mm string), topic (string), postFocus (string describing the post angle), goal (string e.g. "Educate", "Engage", "Promote"), voice (string e.g. "Professional", "Casual"), platforms (array of platform names), text (optional string — the full post text; if omitted, text will be auto-generated from the brand DNA and plan details)).',
    execute: async (input: string) => {
      let parsed: {
        plan?: Array<{
          date?: string;
          time?: string;
          topic?: string;
          postFocus?: string;
          goal?: string;
          voice?: string;
          platforms?: string[];
          text?: string;
        }>;
      };
      try {
        parsed = typeof input === 'string' ? JSON.parse(input) : input;
      } catch {
        return { error: 'Invalid input. Expected a JSON object with a "plan" array.' };
      }

      const planItems = parsed.plan || [];
      if (planItems.length === 0) {
        return { error: 'Plan array is empty. Nothing to execute.' };
      }

      // If any items are missing text, generate it server-side using brand DNA
      const needsGeneration = planItems.some((item) => !item.text?.trim());
      let brandContext = '';
      if (needsGeneration) {
        try {
          const [brandDna, voiceProfiles] = await Promise.all([
            getWorkspaceBrandDNA(workspaceId),
            getWorkspaceVoiceProfiles(workspaceId),
          ]);

          const identity = brandDna?.brandIdentity;
          const guidelines = brandDna?.contentGuidelines;
          brandContext = [
            `Brand: ${identity?.brandName || 'Unknown'}`,
            `Website: ${identity?.website || ''}`,
            `Tone of voice: ${getStringArrayValue(guidelines?.toneOfVoice).join(', ')}`,
            `Target audience: ${getStringArrayValue(guidelines?.targetAudience).join(', ')}`,
            `Main goals: ${getStringArrayValue(guidelines?.mainGoals).join(', ')}`,
            guidelines?.keyMessages ? `Key messages: ${guidelines.keyMessages}` : '',
            guidelines?.contentThemes ? `Content themes: ${guidelines.contentThemes}` : '',
            `Additional guidance: ${getStringValue(guidelines?.additionalGuidance)}`,
            `Include hashtags: ${guidelines?.includeHashtags || 'no'}`,
            `Include emojis: ${guidelines?.includeEmojis || 'no'}`,
          ].filter(Boolean).join('\n');

          if (voiceProfiles && voiceProfiles.length > 0) {
            for (const vp of voiceProfiles) {
              if (planItems.some((item) => item.platforms?.includes(vp.platform))) {
                brandContext += `\n\nVoice profile for ${vp.platform} (@${vp.accountHandle}): ${JSON.stringify(vp.voiceAnalysis)}`;
              }
            }
          }
        } catch (err) {
          console.error('[executeContentPlan] Failed to fetch brand context:', err);
        }
      }

      const postIds: string[] = [];
      const errors: string[] = [];
      const createdPosts: Array<{ topic: string; date: string; platforms: string[] }> = [];

      for (const item of planItems) {
        let text = item.text?.trim() || '';

        // Generate text if missing
        if (!text && brandContext) {
          try {
            text = await generatePostText(item, brandContext);
          } catch (err) {
            console.error(`[executeContentPlan] Failed to generate text for "${item.topic}":`, err);
            errors.push(`Failed to generate text for "${item.topic || 'untitled'}".`);
            continue;
          }
        }

        if (!text) {
          errors.push(`Skipped item "${item.topic || 'untitled'}" — no text could be generated.`);
          continue;
        }

        // Build scheduledFor from date + time
        let scheduledFor: Date | undefined;
        if (item.date) {
          const d = new Date(item.date);
          if (item.time) {
            const [hours, minutes] = item.time.split(':').map(Number);
            d.setHours(hours || 0, minutes || 0, 0, 0);
          }
          scheduledFor = d;
        }

        try {
          const result = await createDraftPost({
            workspaceId,
            ownerId: userId,
            text,
            platforms: item.platforms,
            goal: item.goal,
            voice: item.voice,
            postFocus: item.postFocus,
            topicTitle: item.topic,
            scheduledFor,
          });
          postIds.push(result.postId);
          createdPosts.push({
            topic: item.topic || 'Untitled',
            date: item.date || '',
            platforms: item.platforms || [],
          });
        } catch (err) {
          console.error(`[executeContentPlan] Failed to create post for "${item.topic}":`, err);
          errors.push(`Failed to create post for "${item.topic || 'untitled'}".`);
        }
      }

      return {
        success: true,
        created: postIds.length,
        postIds,
        createdPosts,
        ...(errors.length > 0 ? { errors } : {}),
      };
    },
  });
}

/**
 * Generate post text for a plan item using Vertex AI directly.
 * Used as a fallback when the agent model doesn't provide text.
 */
async function generatePostText(
  item: {
    topic?: string;
    postFocus?: string;
    goal?: string;
    voice?: string;
    platforms?: string[];
  },
  brandContext: string
): Promise<string> {
  const vertexAI = getVertexAI();
  const model = vertexAI.getGenerativeModel({ model: TEXT_MODEL });

  const platform = item.platforms?.[0] || 'linkedin';
  const prompt = `Write a social media post for ${platform}.

${brandContext}

Topic: ${item.topic || 'General'}
Focus: ${item.postFocus || item.topic || 'General content'}
Goal: ${item.goal || 'Engage'}
Voice/Tone: ${item.voice || 'Professional'}

Write ONLY the post text — no titles, labels, explanations, or meta-commentary. The post should be ready to publish as-is. Make it compelling, on-brand, and appropriate for ${platform}. Follow the brand's guidelines for hashtags and emojis.
If a voice profile is provided for ${platform}, it takes precedence over the generic brand tone — match the user's authentic writing style, mannerisms, sentence structure, emoji usage, and content themes from that platform.`;

  const result = await model.generateContent(prompt);
  const response = result.response;
  const text = response.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
  return text;
}

export function createDeletePostTool() {
  return new FunctionTool({
    name: 'deletePost',
    description:
      'Deletes a post from the workspace. Use this ONLY when the user explicitly asks to delete a specific post. You must know the post ID (get it from getPosts first). Pass a JSON object with: postId (required string). Always confirm with the user before deleting.',
    execute: async (input: string) => {
      let parsed: { postId?: string };
      try {
        parsed = typeof input === 'string' ? JSON.parse(input) : input;
      } catch {
        return { error: 'Invalid input. Expected a JSON object with a "postId" field.' };
      }

      const postId = parsed.postId?.trim();
      if (!postId) {
        return { error: 'Post ID is required.' };
      }

      await deletePostFromWorkspace(postId);

      return {
        success: true,
        postId,
        message: 'Post deleted successfully.',
      };
    },
  });
}

export function createGetVoiceProfilesTool(workspaceId: string) {
  return new FunctionTool({
    name: 'getVoiceProfiles',
    description:
      'Retrieves per-platform voice profiles that describe how the user actually writes on each social platform. Returns writing style analysis including tone descriptors, vocabulary level, emoji usage, hashtag patterns, example phrases, and unique mannerisms. Use this alongside getBrandDNA when creating posts to match the user\'s authentic voice on each platform.',
    execute: async () => {
      try {
        const profiles = await getWorkspaceVoiceProfiles(workspaceId);
        if (profiles.length === 0) {
          return { profiles: [], message: 'No voice profiles available yet. Posts will be created using brand DNA guidelines.' };
        }

        return {
          profiles: profiles.map((p) => ({
            platform: p.platform,
            accountName: p.accountName,
            accountHandle: p.accountHandle,
            postCount: p.voicePostCount,
            analysis: p.voiceAnalysis,
          })),
        };
      } catch (error) {
        console.error('[getVoiceProfiles] Error:', error);
        return { error: 'Failed to retrieve voice profiles. Please try again.' };
      }
    },
  });
}

/**
 * Execute a content plan directly (bypassing the agent).
 * Used as a fallback when the agent model fails to call executeContentPlan.
 */
export async function executeContentPlanDirect(
  workspaceId: string,
  userId: string,
  planItems: Array<{
    date?: string;
    time?: string;
    topic?: string;
    postFocus?: string;
    goal?: string;
    voice?: string;
    platforms?: string[];
    text?: string;
  }>
): Promise<{
  success: boolean;
  created: number;
  createdPosts: Array<{ topic: string; date: string; platforms: string[] }>;
  errors: string[];
}> {
  // Fetch brand context for text generation
  let brandContext = '';
  try {
    const [brandDna, voiceProfiles] = await Promise.all([
      getWorkspaceBrandDNA(workspaceId),
      getWorkspaceVoiceProfiles(workspaceId),
    ]);

    const identity = brandDna?.brandIdentity;
    const guidelines = brandDna?.contentGuidelines;
    brandContext = `Brand: ${identity?.brandName || 'Unknown'}
Website: ${identity?.website || ''}
Tone of voice: ${getStringArrayValue(guidelines?.toneOfVoice).join(', ')}
Target audience: ${getStringArrayValue(guidelines?.targetAudience).join(', ')}
Main goals: ${getStringArrayValue(guidelines?.mainGoals).join(', ')}
Additional guidance: ${getStringValue(guidelines?.additionalGuidance)}
Include hashtags: ${guidelines?.includeHashtags || 'no'}
Include emojis: ${guidelines?.includeEmojis || 'no'}`;

    if (voiceProfiles && voiceProfiles.length > 0) {
      for (const vp of voiceProfiles) {
        if (planItems.some((item) => item.platforms?.includes(vp.platform))) {
          brandContext += `\n\nVoice profile for ${vp.platform} (@${vp.accountHandle}): ${JSON.stringify(vp.voiceAnalysis)}`;
        }
      }
    }
  } catch (err) {
    console.error('[executeContentPlanDirect] Failed to fetch brand context:', err);
  }

  const createdPosts: Array<{ topic: string; date: string; platforms: string[] }> = [];
  const errors: string[] = [];

  for (const item of planItems) {
    let text = item.text?.trim() || '';

    // Generate text if missing
    if (!text && brandContext) {
      try {
        text = await generatePostText(item, brandContext);
      } catch (err) {
        console.error(`[executeContentPlanDirect] Failed to generate text for "${item.topic}":`, err);
        errors.push(`Failed to generate text for "${item.topic || 'untitled'}".`);
        continue;
      }
    }

    if (!text) {
      errors.push(`Skipped item "${item.topic || 'untitled'}" — no text could be generated.`);
      continue;
    }

    // Build scheduledFor from date + time
    let scheduledFor: Date | undefined;
    if (item.date) {
      const d = new Date(item.date);
      if (item.time) {
        const [hours, minutes] = item.time.split(':').map(Number);
        d.setHours(hours || 0, minutes || 0, 0, 0);
      }
      scheduledFor = d;
    }

    try {
      await createDraftPost({
        workspaceId,
        ownerId: userId,
        text,
        platforms: item.platforms,
        goal: item.goal,
        voice: item.voice,
        postFocus: item.postFocus,
        topicTitle: item.topic,
        scheduledFor,
      });
      createdPosts.push({
        topic: item.topic || 'Untitled',
        date: item.date || '',
        platforms: item.platforms || [],
      });
    } catch (err) {
      console.error(`[executeContentPlanDirect] Failed to create post for "${item.topic}":`, err);
      errors.push(`Failed to create post for "${item.topic || 'untitled'}".`);
    }
  }

  return {
    success: createdPosts.length > 0,
    created: createdPosts.length,
    createdPosts,
    errors,
  };
}
