/**
 * Shared website URL validation utilities
 */

/**
 * Validates a website URL format (client-side)
 * Returns null if valid, error message if invalid
 */
export function validateWebsiteFormat(url: string): string | null {
  if (!url || url.trim() === '') {
    return null; // Empty is allowed (optional field)
  }

  const trimmedUrl = url.trim().toLowerCase();

  // Remove protocol if present for validation
  const urlWithoutProtocol = trimmedUrl.replace(/^https?:\/\//, '');

  // Remove www. if present
  const urlWithoutWww = urlWithoutProtocol.replace(/^www\./, '');

  // Extract domain (before any path)
  const domain = urlWithoutWww.split('/')[0];

  // Basic domain format validation
  // Must have at least one dot, valid characters only
  const domainPattern = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

  if (!domainPattern.test(domain)) {
    return 'invalidUrl';
  }

  // Check TLD length (must be 2-63 characters)
  const parts = domain.split('.');
  const tld = parts[parts.length - 1];

  if (tld.length < 2 || tld.length > 63) {
    return 'invalidDomain';
  }

  // Domain part (without TLD) shouldn't be too short
  const domainName = parts.slice(0, -1).join('.');
  if (domainName.length < 1) {
    return 'invalidDomain';
  }

  return null;
}

/**
 * Normalizes a website URL for storage
 * Removes protocol prefix, keeps domain and path
 */
export function normalizeWebsiteUrl(url: string): string {
  if (!url || url.trim() === '') {
    return '';
  }

  let normalized = url.trim().toLowerCase();

  // Remove protocol
  normalized = normalized.replace(/^https?:\/\//, '');

  // Remove trailing slash
  normalized = normalized.replace(/\/$/, '');

  return normalized;
}

/**
 * Extracts the domain from a URL (for favicon fetching, etc.)
 */
export function extractDomain(url: string): string | null {
  if (!url || url.trim() === '') {
    return null;
  }

  let normalized = url.trim().toLowerCase();
  normalized = normalized.replace(/^https?:\/\//, '');
  normalized = normalized.replace(/^www\./, '');

  const domain = normalized.split('/')[0];

  // Validate it looks like a domain
  if (!domain || !domain.includes('.')) {
    return null;
  }

  return domain;
}

/**
 * Checks if a domain format is valid enough to attempt favicon fetch
 */
export function isValidDomainFormat(domain: string): boolean {
  if (!domain) return false;

  const parts = domain.split('.');

  return (
    parts.length >= 2 &&
    parts.every(part => part.length > 0) &&
    parts[parts.length - 1].length >= 2 &&
    !domain.startsWith('.') &&
    !domain.endsWith('.') &&
    /^[a-z0-9.-]+$/.test(domain)
  );
}
