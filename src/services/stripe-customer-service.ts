import Stripe from 'stripe';
import { getAdminDb, admin } from '@/lib/firebase-admin';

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
              console.error('❌ Error updating customer metadata:', updateError);
              // Continue even if metadata update fails
            }
          }

          // Ensure Firestore is up to date (in case it was out of sync)
          try {
            await userRef.set(
              { stripeCustomerId, updatedAt: admin.firestore.Timestamp.now() },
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
      } catch {
        console.log('⚠️ Customer not found in Stripe, will search/create new one:', stripeCustomerId);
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
                console.error('❌ Error updating customer metadata:', updateError);
                // Continue even if metadata update fails
              }
            }

            // Update Firestore with the found customer ID
            try {
              await userRef.set(
                { 
                  stripeCustomerId, 
                  updatedAt: admin.firestore.Timestamp.now() 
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
        console.error('❌ Error searching for customer by email:', error);
        // Continue to create new customer
      }
    }

    // Step 4: If still not found, create new customer with idempotency key
    if (!stripeCustomerId) {
      try {
        // Generate idempotency key based on Firebase UID to prevent race conditions
        const idempotencyKey = `customer-create-${userId}`;

        const customer = await stripe.customers.create(
          {
            email: userEmail,
            name: userName,
            metadata: {
              firebase_uid: userId,
              user_id: userId,
              ...metadata
            }
          },
          {
            idempotencyKey
          }
        );

        stripeCustomerId = customer.id;
        console.log('✅ Created new Stripe customer:', stripeCustomerId);
        console.log('🔍 Customer metadata:', customer.metadata);

        // Update Firestore with the new customer ID
        try {
          await userRef.set(
            { 
              stripeCustomerId, 
              updatedAt: admin.firestore.Timestamp.now() 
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
        
        // If idempotency key conflict, try to retrieve the existing customer
        if (customerError instanceof Stripe.errors.StripeError && 
            customerError.code === 'idempotency_key_in_use') {
          // Wait a bit and retry getting from Firestore (another request may have created it)
          await new Promise(resolve => setTimeout(resolve, 100));
          const retryDoc = await userRef.get();
          const retryData = retryDoc.data();
          if (retryData?.stripeCustomerId) {
            console.log('✅ Found customer created by concurrent request:', retryData.stripeCustomerId);
            return retryData.stripeCustomerId as string;
          }
        }
        
        throw new Error('Failed to create Stripe customer');
      }
    }

    // This should never be reached, but TypeScript needs it
    return stripeCustomerId;
  }
}
