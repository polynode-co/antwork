import Stripe from 'stripe';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp, FieldValue } from 'firebase-admin/firestore';
import { reportServerError } from '@/lib/server-error-reporting';

const adminDb = getAdminDb();

export interface GetOrCreateStripeCustomerParams {
  userId: string;
  userEmail: string;
  userName?: string;
  metadata?: Record<string, string>;
}

/**
 * Centralized service for managing Stripe customers
 * Prevents duplicate customer creation by:
 * 1. Checking Firestore first (source of truth for Firebase UID → Stripe Customer ID mapping)
 * 2. If not in Firestore, searching Stripe by email
 * 3. Creating new customer only if not found, with idempotency key
 * 4. Always updating Firestore after finding/creating customer
 */
export class StripeCustomerService {
  private static COLLECTION_NAME = 'users';

  /**
   * The user's Stripe customer, if they already have a live one, or null.
   * Never creates one: a plan checkout without a customer lets Stripe create
   * it when the payment completes, so opening Checkout and leaving no longer
   * leaves an empty customer behind.
   */
  static async findStripeCustomer(stripe: Stripe, userId: string): Promise<string | null> {
    const userDoc = await adminDb.collection(this.COLLECTION_NAME).doc(userId).get();
    const stored = userDoc.data()?.stripeCustomerId as string | undefined;
    if (!stored) return null;
    try {
      const customer = await stripe.customers.retrieve(stored);
      return customer.deleted ? null : stored;
    } catch (error) {
      if ((error as { code?: string })?.code === 'resource_missing') return null;
      throw error;
    }
  }

  /**
   * Get or create a Stripe customer for a Firebase user
   * 
   * @param stripe - Initialized Stripe instance
   * @param params - User information and optional metadata
   * @returns Stripe customer ID
   */
  static async getOrCreateStripeCustomer(
    stripe: Stripe,
    params: GetOrCreateStripeCustomerParams
  ): Promise<string> {
    const { userId, userEmail, userName, metadata = {} } = params;

    // Step 1: Check Firestore for existing Stripe customer ID
    const userRef = adminDb.collection(this.COLLECTION_NAME).doc(userId);
    let userDoc;
    try {
      userDoc = await userRef.get();
    } catch (error: unknown) {
      // Handle Google Cloud authentication errors
      const errorMessage = (error instanceof Error ? error.message : String(error)) || '';
      const errorDetails = (error && typeof error === 'object' && 'details' in error ? String(error.details) : '') || '';
      
      if (errorMessage.includes('invalid_grant') || 
          errorMessage.includes('invalid_rapt') ||
          errorDetails.includes('invalid_grant') ||
          errorDetails.includes('reauth')) {
        const isLocalDev = process.env.NODE_ENV === 'development';
        const credentialHint = isLocalDev 
          ? 'Run: gcloud auth application-default login'
          : 'Check service account credentials in Cloud Run';
        
        throw new Error(
          `Google Cloud authentication failed. Credentials may be expired or invalid. ${credentialHint}. ` +
          `Original error: ${errorMessage || errorDetails}`
        );
      }
      throw error;
    }
    
    const userData = userDoc.data();
    let stripeCustomerId = userData?.stripeCustomerId as string | undefined;

    // Step 2: If found in Firestore, verify customer exists in Stripe and is not deleted
    if (stripeCustomerId) {
      try {
        const existingCustomer = await stripe.customers.retrieve(stripeCustomerId);
        
        if (existingCustomer.deleted) {
          console.log('⚠️ Customer was deleted in Stripe, will search/create new one:', stripeCustomerId);
          stripeCustomerId = undefined; // Force search/create new customer
        } else {
          console.log('✅ Found existing Stripe customer in Firestore:', stripeCustomerId);
          
          // Update metadata to ensure Firebase UID is set
          const customer = existingCustomer as Stripe.Customer;
          const needsMetadataUpdate = 
            !customer.metadata?.firebase_uid || 
            !customer.metadata?.user_id ||
            Object.keys(metadata).some(key => customer.metadata?.[key] !== metadata[key]);

          if (needsMetadataUpdate) {
            try {
              await stripe.customers.update(stripeCustomerId, {
                metadata: {
                  firebase_uid: userId,
                  user_id: userId,
                  ...customer.metadata, // Preserve existing metadata
                  ...metadata, // Override with new metadata
                }
              });
              console.log('✅ Updated existing customer metadata:', stripeCustomerId);
            } catch (updateError) {
              // error-reporting: log-only — metadata is a convenience for the
              // Stripe dashboard; the customer id is already correct.
              console.error('❌ Error updating customer metadata:', updateError);
            }
          }

          // Ensure Firestore is up to date (in case it was out of sync)
          try {
            await userRef.set(
              { stripeCustomerId, updatedAt: Timestamp.now() },
              { merge: true }
            );
          } catch (error: unknown) {
            // Handle Google Cloud authentication errors when updating Firestore
            const errorMessage = (error instanceof Error ? error.message : String(error)) || '';
            const errorDetails = (error && typeof error === 'object' && 'details' in error ? String(error.details) : '') || '';
            
            if (errorMessage.includes('invalid_grant') || 
                errorMessage.includes('invalid_rapt') ||
                errorDetails.includes('invalid_grant') ||
                errorDetails.includes('reauth')) {
              const isLocalDev = process.env.NODE_ENV === 'development';
              const credentialHint = isLocalDev 
                ? 'Run: gcloud auth application-default login'
                : 'Check service account credentials in Cloud Run';
              
              throw new Error(
                `Google Cloud authentication failed while updating Firestore. Credentials may be expired or invalid. ${credentialHint}. ` +
                `Original error: ${errorMessage || errorDetails}`
              );
            }
            throw error;
          }

          return stripeCustomerId;
        }
      } catch (retrieveError) {
        // error-reporting: log-only — a stale customer id in Firestore is an
        // expected state (test-mode wipe, deleted customer); the ladder below
        // is the designed recovery.
        console.log('⚠️ Customer not found in Stripe, will search/create new one:', stripeCustomerId);
        console.error('Customer retrieve error:', retrieveError);
        
        // Clear the stale customer ID from Firestore
        try {
          await userRef.set(
            { stripeCustomerId: FieldValue.delete(), updatedAt: Timestamp.now() },
            { merge: true }
          );
          console.log('✅ Cleared stale customer ID from Firestore');
        } catch (deleteError) {
          // error-reporting: log-only — the stale id is re-cleared on the next
          // call; the customer is still resolved below either way.
          console.error('❌ Error clearing stale customer ID from Firestore:', deleteError);
        }
        
        stripeCustomerId = undefined; // Force search/create new customer
      }
    }

    // Step 3: If not found in Firestore, search Stripe by email
    if (!stripeCustomerId && userEmail) {
      try {
        const existingCustomers = await stripe.customers.list({
          email: userEmail,
          limit: 1
        });

        if (existingCustomers.data.length > 0) {
          const existingCustomer = existingCustomers.data[0];
          
          // Verify customer is not deleted
          if (!existingCustomer.deleted) {
            stripeCustomerId = existingCustomer.id;
            console.log('✅ Found existing customer by email in Stripe:', stripeCustomerId);

            // Update metadata to ensure Firebase UID is set
            const needsMetadataUpdate = 
              !existingCustomer.metadata?.firebase_uid || 
              !existingCustomer.metadata?.user_id ||
              Object.keys(metadata).some(key => existingCustomer.metadata?.[key] !== metadata[key]);

            if (needsMetadataUpdate) {
              try {
                await stripe.customers.update(stripeCustomerId, {
                  metadata: {
                    firebase_uid: userId,
                    user_id: userId,
                    ...existingCustomer.metadata, // Preserve existing metadata
                    ...metadata, // Override with new metadata
                  }
                });
                console.log('✅ Updated existing customer metadata:', stripeCustomerId);
              } catch (updateError) {
                // error-reporting: log-only — dashboard metadata only.
                console.error('❌ Error updating customer metadata:', updateError);
              }
            }

            // Update Firestore with the found customer ID
            try {
              await userRef.set(
                { 
                  stripeCustomerId, 
                  updatedAt: Timestamp.now() 
                },
                { merge: true }
              );
            } catch (error: unknown) {
              // Handle Google Cloud authentication errors when updating Firestore
              const errorMessage = (error instanceof Error ? error.message : String(error)) || '';
              const errorDetails = (error && typeof error === 'object' && 'details' in error ? String(error.details) : '') || '';
              
              if (errorMessage.includes('invalid_grant') || 
                  errorMessage.includes('invalid_rapt') ||
                  errorDetails.includes('invalid_grant') ||
                  errorDetails.includes('reauth')) {
                const isLocalDev = process.env.NODE_ENV === 'development';
                const credentialHint = isLocalDev 
                  ? 'Run: gcloud auth application-default login'
                  : 'Check service account credentials in Cloud Run';
                
                throw new Error(
                  `Google Cloud authentication failed while updating Firestore. Credentials may be expired or invalid. ${credentialHint}. ` +
                  `Original error: ${errorMessage || errorDetails}`
                );
              }
              throw error;
            }

            return stripeCustomerId;
          }
        }
      } catch (error) {
        // error-reporting: log-only — one rung of the documented retrieve → search → create ladder; the next rung still runs.
        console.error('❌ Error searching for customer by email:', error);
      }
    }

    // Step 4: If still not found, create new customer with idempotency key
    if (!stripeCustomerId) {
      try {
        // Generate idempotency key based on Firebase UID to prevent race conditions
        const idempotencyKey = `customer-create-${userId}`;

        // Create customer with idempotency key
        let customer = await stripe.customers.create(
          {
            email: userEmail,
            name: userName,
            metadata: {
              firebase_uid: userId,
              user_id: userId,
              // PostHog's Stripe warehouse source joins a customer to a person
              // on this exact key and no other. `firebase_uid` already holds the
              // same value, but PostHog does not look at it — so without this
              // the connected source lists customers it cannot attribute, and
              // no cohort can be split by what someone actually pays.
              posthog_person_distinct_id: userId,
              ...metadata
            }
          },
          {
            idempotencyKey
          }
        );
        
        // Verify the customer is not deleted (idempotency can return deleted customers in test mode)
        // The create API response doesn't include the 'deleted' field, so we must retrieve to check
        const verifiedCustomer = await stripe.customers.retrieve(customer.id);
        
        // Check if idempotency returned a deleted customer (common in test mode)
        // This happens when the same user was created+deleted before within 24h idempotency window
        if (verifiedCustomer.deleted) {
          console.log('⚠️ Idempotency returned deleted customer, creating new one without idempotency key:', customer.id);
          
          // Create without idempotency key to force new customer
          customer = await stripe.customers.create({
            email: userEmail,
            name: userName,
            metadata: {
              firebase_uid: userId,
              user_id: userId,
              posthog_person_distinct_id: userId,
              ...metadata
            }
          });
          
          console.log('✅ Created new customer without idempotency:', customer.id);
        }
        
        stripeCustomerId = customer.id;
        console.log('✅ Created new Stripe customer:', stripeCustomerId);
        console.log('🔍 Customer metadata:', customer.metadata);

        // Update Firestore with the new customer ID
        try {
          await userRef.set(
            { 
              stripeCustomerId, 
              updatedAt: Timestamp.now() 
            },
            { merge: true }
          );
        } catch (error: unknown) {
          // Handle Google Cloud authentication errors when updating Firestore
          const errorMessage = (error instanceof Error ? error.message : String(error)) || '';
          const errorDetails = (error && typeof error === 'object' && 'details' in error ? String(error.details) : '') || '';
          
          if (errorMessage.includes('invalid_grant') || 
              errorMessage.includes('invalid_rapt') ||
              errorDetails.includes('invalid_grant') ||
              errorDetails.includes('reauth')) {
            const isLocalDev = process.env.NODE_ENV === 'development';
            const credentialHint = isLocalDev 
              ? 'Run: gcloud auth application-default login'
              : 'Check service account credentials in Cloud Run';
            
            throw new Error(
              `Google Cloud authentication failed while updating Firestore. Credentials may be expired or invalid. ${credentialHint}. ` +
              `Original error: ${errorMessage || errorDetails}`
            );
          }
          throw error;
        }

        return stripeCustomerId;
      } catch (customerError) {
        console.error('❌ Error creating Stripe customer:', customerError);
        
        // Handle idempotency errors - means customer was already created with different parameters
        if (customerError instanceof Stripe.errors.StripeIdempotencyError || 
            (customerError instanceof Stripe.errors.StripeError && 
             customerError.code === 'idempotency_key_in_use')) {
          console.log('⚠️ Idempotency conflict - searching for existing customer by email');
          
          // Search for customer by email since idempotency key was already used
          try {
            const existingCustomers = await stripe.customers.list({
              email: userEmail,
              limit: 1
            });

            if (existingCustomers.data.length > 0) {
              const existingCustomer = existingCustomers.data[0];
              
              if (!existingCustomer.deleted) {
                stripeCustomerId = existingCustomer.id;
                console.log('✅ Found existing customer by email after idempotency conflict:', stripeCustomerId);

                // Verify customer still exists by attempting to update metadata
                try {
                  await stripe.customers.update(stripeCustomerId, {
                    metadata: {
                      firebase_uid: userId,
                      user_id: userId,
                      ...existingCustomer.metadata, // Preserve existing
                      ...metadata, // Add new metadata
                    }
                  });
                  console.log('✅ Updated customer metadata after idempotency conflict');
                  
                  // Update Firestore only if metadata update succeeded
                  await userRef.set(
                    { stripeCustomerId, updatedAt: Timestamp.now() },
                    { merge: true }
                  );

                  return stripeCustomerId;
                } catch (updateError) {
                  // error-reporting: log-only — one rung of the documented retrieve → search → create ladder; the next rung still runs.
                  console.error('❌ Error updating customer metadata:', updateError);
                  // If customer doesn't exist, don't return it - continue to next search method
                  if (updateError instanceof Stripe.errors.StripeInvalidRequestError && 
                      updateError.code === 'resource_missing') {
                    console.log('⚠️ Customer from email search was deleted, trying metadata search');
                    stripeCustomerId = undefined;
                  } else {
                    // For other errors, still try to use the customer
                    await userRef.set(
                      { stripeCustomerId, updatedAt: Timestamp.now() },
                      { merge: true }
                    );
                    return stripeCustomerId;
                  }
                }
              }
            }
            
            // Try searching by firebase_uid in metadata as fallback
            console.log('⚠️ Email search failed, trying metadata search for firebase_uid:', userId);
            try {
              const metadataCustomers = await stripe.customers.search({
                query: `metadata['firebase_uid']:'${userId}' OR metadata['user_id']:'${userId}'`,
                limit: 1
              });
              
              if (metadataCustomers.data.length > 0) {
                const foundCustomer = metadataCustomers.data[0];
                if (!foundCustomer.deleted) {
                  stripeCustomerId = foundCustomer.id;
                  console.log('✅ Found customer by metadata after idempotency conflict:', stripeCustomerId);
                  
                  // Verify customer still exists by attempting to update metadata
                  try {
                    await stripe.customers.update(stripeCustomerId, {
                      metadata: {
                        firebase_uid: userId,
                        user_id: userId,
                        ...foundCustomer.metadata,
                        ...metadata,
                      }
                    });
                    
                    // Update Firestore only if metadata update succeeded
                    await userRef.set(
                      { stripeCustomerId, updatedAt: Timestamp.now() },
                      { merge: true }
                    );
                    
                    return stripeCustomerId;
                  } catch (updateError) {
                    // error-reporting: log-only — one rung of the documented retrieve → search → create ladder; the next rung still runs.
                    console.error('❌ Error updating metadata:', updateError);
                    // If customer doesn't exist, don't return it - continue to create new one
                    if (updateError instanceof Stripe.errors.StripeInvalidRequestError && 
                        updateError.code === 'resource_missing') {
                      console.log('⚠️ Customer from metadata search was deleted, will create new one');
                      stripeCustomerId = undefined;
                    } else {
                      // For other errors, still try to use the customer
                      await userRef.set(
                        { stripeCustomerId, updatedAt: Timestamp.now() },
                        { merge: true }
                      );
                      return stripeCustomerId;
                    }
                  }
                }
              }
            } catch (metadataSearchError) {
              // error-reporting: log-only — one rung of the documented retrieve → search → create ladder; the next rung still runs.
              console.error('❌ Metadata search also failed:', metadataSearchError);
            }
          } catch (searchError) {
            // error-reporting: log-only — one rung of the documented retrieve → search → create ladder; the next rung still runs.
            console.error('❌ Error searching for customer after idempotency conflict:', searchError);
          }
          
          // If we still can't find the customer, wait and check Firestore
          // (another concurrent request may have created it)
          await new Promise(resolve => setTimeout(resolve, 100));
          const retryDoc = await userRef.get();
          const retryData = retryDoc.data();
          
          if (retryData?.stripeCustomerId) {
            // Verify the customer exists in Stripe before returning it
            try {
              const verifyCustomer = await stripe.customers.retrieve(retryData.stripeCustomerId);
              if (!verifyCustomer.deleted) {
                console.log('✅ Found and verified customer in Firestore after waiting:', retryData.stripeCustomerId);
                return retryData.stripeCustomerId as string;
              } else {
                console.log('⚠️ Customer from Firestore was deleted in Stripe:', retryData.stripeCustomerId);
                // Clear the stale ID
                await userRef.set(
                  { stripeCustomerId: FieldValue.delete(), updatedAt: Timestamp.now() },
                  { merge: true }
                );
              }
            } catch {
              // error-reporting: log-only — stale id, cleared immediately below.
              console.log('⚠️ Customer from Firestore does not exist in Stripe:', retryData.stripeCustomerId);
              // Clear the stale ID
              await userRef.set(
                { stripeCustomerId: FieldValue.delete(), updatedAt: Timestamp.now() },
                { merge: true }
              );
            }
          }
          
          // Last resort: Create new customer WITHOUT idempotency key
          // This happens when original customer was deleted but idempotency key is still cached
          console.log('⚠️ Creating new customer without idempotency key (previous was likely deleted)');
          try {
            const newCustomer = await stripe.customers.create({
              email: userEmail,
              name: userName,
              metadata: {
                firebase_uid: userId,
                user_id: userId,
                posthog_person_distinct_id: userId,
                ...metadata
              }
            });
            
            stripeCustomerId = newCustomer.id;
            console.log('✅ Created new customer without idempotency:', stripeCustomerId);
            
            // Update Firestore
            await userRef.set(
              { stripeCustomerId, updatedAt: Timestamp.now() },
              { merge: true }
            );
            
            return stripeCustomerId;
          } catch (finalError) {
            // Reported, unlike the ladder rungs above: this is the last one.
            // When it fails the user has no Stripe customer at all, so checkout
            // cannot proceed and no later call recovers it.
            await reportServerError(finalError, 'stripe.customer_create_final', {
              distinctId: userId,
            })
          }
        }
        
        throw new Error('Failed to create Stripe customer');
      }
    }

    // This should never be reached, but TypeScript needs it
    return stripeCustomerId;
  }
}
