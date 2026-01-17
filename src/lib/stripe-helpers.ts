/**
 * Stripe Helper Utilities
 * 
 * Centralized utilities for Stripe operations including validation,
 * error handling, and common operations.
 */

/**
 * Validate that a Stripe customer ID is in the correct format
 * 
 * @param customerId - The customer ID to validate
 * @returns true if valid, false otherwise
 */
export function isValidStripeCustomerId(customerId: string | undefined | null): boolean {
  if (!customerId) {
    return false;
  }
  
  // Stripe customer IDs start with 'cus_' and have minimum length
  return customerId.startsWith('cus_') && customerId.length > 4;
}

/**
 * Validate and normalize a Stripe customer ID
 * 
 * @param customerId - The customer ID to validate
 * @returns The validated customer ID, or null if invalid
 */
export function validateStripeCustomerId(customerId: string | undefined | null): string | null {
  if (!customerId) {
    return null;
  }
  
  if (!isValidStripeCustomerId(customerId)) {
    return null;
  }
  
  return customerId;
}

/**
 * Validate that a Stripe subscription ID is in the correct format
 * 
 * @param subscriptionId - The subscription ID to validate
 * @returns true if valid, false otherwise
 */
export function isValidStripeSubscriptionId(subscriptionId: string | undefined | null): boolean {
  if (!subscriptionId) {
    return false;
  }
  
  // Stripe subscription IDs start with 'sub_' and have minimum length
  return subscriptionId.startsWith('sub_') && subscriptionId.length > 4;
}

/**
 * Validate and normalize a Stripe subscription ID
 * 
 * @param subscriptionId - The subscription ID to validate
 * @returns The validated subscription ID, or null if invalid
 */
export function validateStripeSubscriptionId(subscriptionId: string | undefined | null): string | null {
  if (!subscriptionId) {
    return null;
  }
  
  if (!isValidStripeSubscriptionId(subscriptionId)) {
    return null;
  }
  
  return subscriptionId;
}
