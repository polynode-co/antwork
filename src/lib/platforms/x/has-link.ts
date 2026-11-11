/**
 * Whether X will bill this post as one with a URL.
 *
 * X charges $0.015 to create a post and $0.20 when it carries a link, and it
 * links bare domains as well as `https://` ones. A link post costs far more X spend than one
 * without. Deliberately broad: a false positive costs a free
 * user one rewording, a miss costs many posts' worth.
 */
const LINK = /https?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|io|co|net|org|app|ai|dev|xyz|me|ly|gg|tv|es|uk|de|fr|info|biz|site|store|shop|link|page|so|sh|to|cc|us|ca|au|in)\b/i;

export function hasLink(text: string): boolean {
  return LINK.test(text);
}
