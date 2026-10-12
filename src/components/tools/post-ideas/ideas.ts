import type { SocialPlatform } from '@/components/socials/platform-brand';

/**
 * The post ideas behind `/tools/post-ideas`, keyed for their copy in
 * `tools.postIdeas.ideas.<id>` (title + example, en and es).
 *
 * Editorial, not data: each idea is a kind of post a one-brand operator can
 * write from what already happened that week. No idea promises reach or
 * engagement, and the examples carry no figures, so nothing on the page reads
 * as a statistic we never measured.
 */

export type IdeaPlatform = Extract<
  SocialPlatform,
  'linkedin' | 'instagram' | 'x' | 'tiktok' | 'facebook' | 'threads'
>;

export type IdeaGoal = 'launch' | 'trust' | 'engagement' | 'hiring';

export interface PostIdea {
  id: string;
  platform: IdeaPlatform;
  goal: IdeaGoal;
}

/** Filter order. LinkedIn first: it is the query with the most demand. */
export const IDEA_PLATFORMS: IdeaPlatform[] = ['linkedin', 'instagram', 'x', 'tiktok', 'facebook', 'threads'];

export const IDEA_GOALS: IdeaGoal[] = ['launch', 'trust', 'engagement', 'hiring'];

export const POST_IDEAS: PostIdea[] = [
  { id: 'liProblemFirst', platform: 'linkedin', goal: 'launch' },
  { id: 'liThreeLessons', platform: 'linkedin', goal: 'launch' },
  { id: 'liMistake', platform: 'linkedin', goal: 'trust' },
  { id: 'liCustomerStory', platform: 'linkedin', goal: 'trust' },
  { id: 'liRealQuestion', platform: 'linkedin', goal: 'engagement' },
  { id: 'liRoleWeek', platform: 'linkedin', goal: 'hiring' },

  { id: 'igBoxToUse', platform: 'instagram', goal: 'launch' },
  { id: 'igHowItsMade', platform: 'instagram', goal: 'trust' },
  { id: 'igThisOrThat', platform: 'instagram', goal: 'engagement' },
  { id: 'igTopQuestionReel', platform: 'instagram', goal: 'engagement' },
  { id: 'igMeetTeam', platform: 'instagram', goal: 'hiring' },

  { id: 'xShipThread', platform: 'x', goal: 'launch' },
  { id: 'xMonthInPublic', platform: 'x', goal: 'trust' },
  { id: 'xCustomerLesson', platform: 'x', goal: 'trust' },
  { id: 'xOneLineOpinion', platform: 'x', goal: 'engagement' },
  { id: 'xOnePostJob', platform: 'x', goal: 'hiring' },

  { id: 'ttUnboxing', platform: 'tiktok', goal: 'launch' },
  { id: 'ttReplyComment', platform: 'tiktok', goal: 'trust' },
  { id: 'ttBeforeAfter', platform: 'tiktok', goal: 'engagement' },
  { id: 'ttDayInLife', platform: 'tiktok', goal: 'hiring' },

  { id: 'fbAnnouncement', platform: 'facebook', goal: 'launch' },
  { id: 'fbThankRegular', platform: 'facebook', goal: 'trust' },
  { id: 'fbAskLocal', platform: 'facebook', goal: 'engagement' },
  { id: 'fbLocalJob', platform: 'facebook', goal: 'hiring' },

  { id: 'thHeadsUp', platform: 'threads', goal: 'launch' },
  { id: 'thInProgress', platform: 'threads', goal: 'trust' },
  { id: 'thWhatNext', platform: 'threads', goal: 'engagement' },
  { id: 'thFreelancer', platform: 'threads', goal: 'hiring' },
];
