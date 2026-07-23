import { StripeCustomerService } from '@/services/stripe-customer-service';
import { createMockStripe, createStripeResponse } from '../utils/stripe-helpers';
import Stripe from 'stripe';

// Create a shared mock that can be configured in each test
let mockGet: jest.Mock;
let mockSet: jest.Mock;

// Mock Firebase Admin
jest.mock('@/lib/firebase-admin', () => {
  return {
    getAdminDb: jest.fn(() => ({
      collection: jest.fn(() => ({
        doc: jest.fn(() => ({
          get: (...args: any[]) => (mockGet || jest.fn())(...args),
          set: (...args: any[]) => (mockSet || jest.fn())(...args),
        })),
      })),
    })),
    admin: {
      firestore: {
        Timestamp: {
          now: jest.fn(() => ({ seconds: Date.now() / 1000 })),
        },
      },
    },
  };
});

describe('StripeCustomerService', () => {
  let mockStripe: Stripe;

  beforeEach(() => {
    mockStripe = createMockStripe();
    mockGet = jest.fn();
    mockSet = jest.fn();
    jest.clearAllMocks();
  });

  describe('getOrCreateStripeCustomer', () => {
    it('should return existing customer ID from Firestore', async () => {
      const mockDocSnapshot = {
        exists: true,
        data: jest.fn().mockReturnValue({
          stripeCustomerId: 'cus_existing_123',
        }),
      };
      mockGet.mockResolvedValue(mockDocSnapshot);

      // Mock Stripe customer retrieve
      jest.spyOn(mockStripe.customers, 'retrieve').mockResolvedValue(
        createStripeResponse({
          id: 'cus_existing_123',
          object: 'customer',
          deleted: false,
          email: 'test@example.com',
          metadata: {
            firebase_uid: 'test_user_123',
          },
        } as unknown as Stripe.Customer)
      );

      const result = await StripeCustomerService.getOrCreateStripeCustomer(mockStripe, {
        userId: 'test_user_123',
        userEmail: 'test@example.com',
      });

      expect(result).toBe('cus_existing_123');
      expect(mockStripe.customers.retrieve).toHaveBeenCalledWith('cus_existing_123');
    });

    it('should create new customer if not found in Firestore', async () => {
      const mockDocSnapshot = {
        exists: false,
        data: jest.fn().mockReturnValue(null),
      };
      mockGet.mockResolvedValue(mockDocSnapshot);

      // Mock Stripe customer list (no existing customers)
      jest.spyOn(mockStripe.customers, 'list').mockResolvedValue(
        createStripeResponse({
          object: 'list',
          data: [],
          has_more: false,
          url: '',
        } as Stripe.ApiList<Stripe.Customer>)
      );

      // Mock Stripe customer create
      jest.spyOn(mockStripe.customers, 'create').mockResolvedValue(
        createStripeResponse({
          id: 'cus_new_123',
          object: 'customer',
          email: 'test@example.com',
          metadata: {
            firebase_uid: 'test_user_123',
          },
        } as unknown as Stripe.Customer)
      );

      // Source verifies the freshly-created customer isn't a deleted
      // idempotency echo by retrieving it — mock a live (non-deleted) customer.
      jest.spyOn(mockStripe.customers, 'retrieve').mockResolvedValue(
        createStripeResponse({
          id: 'cus_new_123',
          object: 'customer',
          deleted: false,
          email: 'test@example.com',
          metadata: {
            firebase_uid: 'test_user_123',
          },
        } as unknown as Stripe.Customer)
      );

      const result = await StripeCustomerService.getOrCreateStripeCustomer(mockStripe, {
        userId: 'test_user_123',
        userEmail: 'test@example.com',
        userName: 'Test User',
      });

      expect(result).toBe('cus_new_123');
      expect(mockStripe.customers.create).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'test@example.com',
          name: 'Test User',
          metadata: expect.objectContaining({
            firebase_uid: 'test_user_123',
          }),
        }),
        expect.objectContaining({
          idempotencyKey: expect.stringContaining('customer-create-test_user_123'),
        })
      );
    });

    it('should search by email if not found in Firestore', async () => {
      const mockDocSnapshot = {
        exists: false,
        data: jest.fn().mockReturnValue(null),
      };
      mockGet.mockResolvedValue(mockDocSnapshot);

      // Mock Stripe customer list (found by email)
      jest.spyOn(mockStripe.customers, 'list').mockResolvedValue(
        createStripeResponse({
          object: 'list',
          data: [
            {
              id: 'cus_found_by_email',
              object: 'customer',
              deleted: false,
              email: 'test@example.com',
              metadata: {},
            } as unknown as Stripe.Customer,
          ],
          has_more: false,
          url: '',
        } as Stripe.ApiList<Stripe.Customer>)
      );

      // Mock Stripe customer update
      jest.spyOn(mockStripe.customers, 'update').mockResolvedValue(
        createStripeResponse({
          id: 'cus_found_by_email',
          object: 'customer',
          email: 'test@example.com',
          metadata: {
            firebase_uid: 'test_user_123',
          },
        } as unknown as Stripe.Customer)
      );

      const result = await StripeCustomerService.getOrCreateStripeCustomer(mockStripe, {
        userId: 'test_user_123',
        userEmail: 'test@example.com',
      });

      expect(result).toBe('cus_found_by_email');
      expect(mockStripe.customers.list).toHaveBeenCalledWith({
        email: 'test@example.com',
        limit: 1,
      });
      expect(mockStripe.customers.update).toHaveBeenCalledWith(
        'cus_found_by_email',
        expect.objectContaining({
          metadata: expect.objectContaining({
            firebase_uid: 'test_user_123',
          }),
        })
      );
    });

    it('should update metadata when customer exists but metadata is missing', async () => {
      const mockDocSnapshot = {
        exists: true,
        data: jest.fn().mockReturnValue({
          stripeCustomerId: 'cus_existing_123',
        }),
      };
      mockGet.mockResolvedValue(mockDocSnapshot);

      // Mock Stripe customer retrieve (missing metadata)
      jest.spyOn(mockStripe.customers, 'retrieve').mockResolvedValue(
        createStripeResponse({
          id: 'cus_existing_123',
          object: 'customer',
          deleted: false,
          email: 'test@example.com',
          metadata: {}, // Missing firebase_uid
        } as unknown as Stripe.Customer)
      );

      // Mock Stripe customer update
      jest.spyOn(mockStripe.customers, 'update').mockResolvedValue(
        createStripeResponse({
          id: 'cus_existing_123',
          object: 'customer',
          metadata: {
            firebase_uid: 'test_user_123',
          },
        } as unknown as Stripe.Customer)
      );

      await StripeCustomerService.getOrCreateStripeCustomer(mockStripe, {
        userId: 'test_user_123',
        userEmail: 'test@example.com',
      });

      expect(mockStripe.customers.update).toHaveBeenCalledWith(
        'cus_existing_123',
        expect.objectContaining({
          metadata: expect.objectContaining({
            firebase_uid: 'test_user_123',
          }),
        })
      );
    });
  });
});
