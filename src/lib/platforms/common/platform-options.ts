import type { Platform } from './text-validations';

/**
 * The typed, public home for what `ScheduledPost.platformMetadata` holds.
 *
 * Internally that field is an untyped escape hatch keyed by account ID, with a
 * different ad-hoc shape per platform — `{boardId}` on Pinterest, `{publishType}` on Facebook and Instagram, a whole config object
 * on TikTok and YouTube. That is survivable while the only writers ship in this
 * repo. Handing it to a developer raw is not: there is nothing to validate
 * against, no way to say what a platform accepts, and a typo becomes a post
 * that publishes without the setting rather than a request that is refused.
 *
 * So this is the boundary where the divergence gets normalised — deliberately
 * here, where the customer sees it, rather than inside the eight publishers,
 * where they would not. The publishers are untouched.
 *
 * **Unknown keys are refused, from day one.** Loosening a strict API later is
 * easy; tightening a permissive one breaks whoever relied on the permissiveness.
 *
 * Only the platforms the public API has shipped appear here. A platform absent
 * from `PLATFORM_OPTIONS` refuses every option key, which is the correct answer
 * for one whose publish path has not been exercised through this surface yet.
 */

export interface OptionFieldSpec {
  /** Returns an error sentence, or null when the value is acceptable. */
  validate: (value: unknown) => string | null;
}

/**
 * The field validators a platform entry is built from. Exported because no
 * shipped platform uses them right now (X's community fields were the only
 * ones), and the mapper's behaviour is still tested against a spec built here.
 */
export const OPTION_VALIDATORS = {
  boolean: {
    validate: (v: unknown) => (typeof v === 'boolean' ? null : 'must be a boolean'),
  } satisfies OptionFieldSpec,
  nonEmptyString: {
    validate: (v: unknown) =>
      typeof v === 'string' && v.trim().length > 0 ? null : 'must be a non-empty string',
  } satisfies OptionFieldSpec,
};

export type PlatformOptionsSpec = Partial<Record<Platform, Record<string, OptionFieldSpec>>>;

/**
 * What each platform accepts, and nothing more.
 *
 * `linkedin` is present with no fields on purpose. Its publisher reads no
 * metadata at all, so every option key is an error — and an empty entry says
 * "shipped, takes nothing", which an absent entry would not.
 */
export const PLATFORM_OPTIONS: PlatformOptionsSpec = {
  linkedin: {},
  // Took `communityId` / `shareWithFollowers` (post into an X Community) until
  // community posting was removed from every surface. Shipped, takes nothing.
  x: {},
};

/**
 * The Pinterest board, a destination rather than a setting: on the API it
 * travels in `options.pinterest.boardId`; MCP takes it as its own
 * `pinterest_board_id` argument. Either way `validateBoardChoice` checks it
 * against the account's live boards before anything is written.
 */
export const API_BOARD_KEY = 'boardId';

export function isPublicApiPlatform(platform: string): platform is Platform {
  return Object.prototype.hasOwnProperty.call(PLATFORM_OPTIONS, platform);
}

export interface OptionError {
  /** Dotted path into the request body, for the error envelope's `param`. */
  param: string;
  message: string;
}

export interface MappedPlatformOptions {
  /**
   * Keyed by ACCOUNT ID, because that is what every publisher reads. The public
   * request keys by platform, since a caller thinks "post X into this
   * community", not "post account acc_123 into this community".
   */
  platformMetadata: Record<string, Record<string, unknown>>;
  errors: OptionError[];
}

/**
 * Validate `options` against the targets it will be applied to, and fan
 * platform-level settings out onto each account of that platform.
 *
 * `specs` is only ever passed by tests; the routes use the shipped table.
 */
export function mapPlatformOptions(
  options: unknown,
  targets: ReadonlyArray<{ accountId: string | null; platform: Platform | null }>,
  specs: PlatformOptionsSpec = PLATFORM_OPTIONS,
): MappedPlatformOptions {
  const platformMetadata: Record<string, Record<string, unknown>> = {};
  const errors: OptionError[] = [];

  if (options === undefined || options === null) return { platformMetadata, errors };

  if (typeof options !== 'object' || Array.isArray(options)) {
    return { platformMetadata, errors: [{ param: 'options', message: 'must be an object keyed by platform' }] };
  }

  const targetedPlatforms = new Set(targets.map(t => t.platform).filter((p): p is Platform => !!p));

  for (const [platform, raw] of Object.entries(options as Record<string, unknown>)) {
    const spec = specs[platform as Platform];

    if (!spec) {
      errors.push({
        param: `options.${platform}`,
        message: isKnownPlatformName(platform)
          ? `\`${platform}\` is not available through the API yet`
          : `\`${platform}\` is not a platform`,
      });
      continue;
    }

    // Options for a platform nobody in this request posts to are almost always
    // a mistake — a leftover key, or the wrong account list. Silently ignoring
    // them means the setting the caller asked for never happens and nothing
    // says so.
    if (!targetedPlatforms.has(platform as Platform)) {
      errors.push({
        param: `options.${platform}`,
        message: `no ${platform} account is targeted by this request`,
      });
      continue;
    }

    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      errors.push({ param: `options.${platform}`, message: 'must be an object' });
      continue;
    }

    const entries = Object.entries(raw as Record<string, unknown>);
    const accepted: Record<string, unknown> = {};
    let rejectedAField = false;

    for (const [field, value] of entries) {
      const fieldSpec = spec[field];
      if (!fieldSpec) {
        const allowed = Object.keys(spec);
        errors.push({
          param: `options.${platform}.${field}`,
          message: allowed.length
            ? `unknown option. ${platform} accepts: ${allowed.join(', ')}`
            : `${platform} accepts no options`,
        });
        rejectedAField = true;
        continue;
      }
      const problem = fieldSpec.validate(value);
      if (problem) {
        errors.push({ param: `options.${platform}.${field}`, message: problem });
        rejectedAField = true;
        continue;
      }
      accepted[field] = value;
    }

    // All or nothing per platform. Applying the half that parsed would post
    // with settings the caller did not ask for, which is worse than refusing.
    // The routes refuse on any error anyway, so this only matters to a future
    // caller that reads `platformMetadata` without checking `errors` — which is
    // exactly the caller this guards against.
    if (rejectedAField || Object.keys(accepted).length === 0) continue;

    for (const target of targets) {
      if (target.platform !== platform || !target.accountId) continue;
      platformMetadata[target.accountId] = { ...(platformMetadata[target.accountId] ?? {}), ...accepted };
    }
  }

  return { platformMetadata, errors };
}

/** Distinguishes "real platform, not shipped here" from "not a platform". */
function isKnownPlatformName(value: string): boolean {
  return ['x', 'linkedin', 'facebook', 'threads', 'instagram', 'youtube', 'tiktok', 'pinterest', 'bluesky'].includes(value);
}
