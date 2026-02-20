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
} from '@/services/admin-service';
import type { BilingualString, BilingualStringArray } from '@/types/database';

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
      'Retrieves recent posts from this workspace. Returns up to 50 posts with their content, platforms, status, scheduled date, and performance data.',
    execute: async () => {
      try {
        const posts = await getWorkspacePosts(workspaceId, { limit: 50 });
        if (posts.length === 0) return { posts: [], message: 'No posts found in this workspace.' };

        return {
          posts: posts.map((post) => ({
            id: post.id,
            text: post.content?.text || '',
            platforms: post.platforms || [],
            status: post.status,
            scheduledFor: post.scheduledFor instanceof Date ? post.scheduledFor.toISOString() : (post.scheduledFor || null),
            goal: post.goal || '',
            topicTitle: post.topicTitle || '',
            hashtags: post.content?.hashtags || [],
          })),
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
