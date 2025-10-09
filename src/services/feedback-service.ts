import { collection, addDoc, serverTimestamp, Timestamp, FieldValue } from 'firebase/firestore';
import { db } from '@/lib/firebase';

export interface BugReportData {
  title: string;
  description: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  browser?: string;
  userId: string;
  userEmail: string;
  createdAt: FieldValue | Date | Timestamp;
  status: 'open' | 'in-progress' | 'resolved' | 'closed';
}

export interface SupportRequestData {
  subject: string;
  category: 'account' | 'technical' | 'features' | 'general';
  description: string;
  userId: string;
  userEmail: string;
  createdAt: FieldValue | Date | Timestamp;
  status: 'open' | 'in-progress' | 'resolved' | 'closed';
}

export interface FeatureRequestData {
  title: string;
  description: string;
  useCase: string;
  priority: 'nice-to-have' | 'would-help' | 'important' | 'critical';
  userId: string;
  userEmail: string;
  createdAt: FieldValue | Date | Timestamp;
  status: 'requested' | 'under-review' | 'planned' | 'in-development' | 'completed' | 'rejected';
  votes: number;
}

export class FeedbackService {
  // Collection names
  static readonly BUG_REPORTS_COLLECTION = 'bug_reports';
  static readonly SUPPORT_REQUESTS_COLLECTION = 'support_requests';
  static readonly FEATURE_REQUESTS_COLLECTION = 'feature_requests';

  /**
   * Submit a bug report to Firestore
   */
  static async submitBugReport(
    formData: Record<string, string>,
    userId: string,
    userEmail: string
  ): Promise<string> {
    try {
      const bugReportData: BugReportData = {
        title: formData.title,
        description: formData.description,
        severity: formData.severity as BugReportData['severity'],
        browser: formData.browser || '',
        userId,
        userEmail,
        createdAt: serverTimestamp(),
        status: 'open'
      };

      const docRef = await addDoc(
        collection(db, this.BUG_REPORTS_COLLECTION),
        bugReportData
      );

      console.log('Bug report submitted successfully with ID:', docRef.id);
      return docRef.id;
    } catch (error) {
      console.error('Error submitting bug report:', error);
      throw new Error('Failed to submit bug report. Please try again.');
    }
  }

  /**
   * Submit a support request to Firestore
   */
  static async submitSupportRequest(
    formData: Record<string, string>,
    userId: string,
    userEmail: string
  ): Promise<string> {
    try {
      const supportRequestData: SupportRequestData = {
        subject: formData.subject,
        category: formData.category as SupportRequestData['category'],
        description: formData.description,
        userId,
        userEmail, // Account email for identification
        createdAt: serverTimestamp(),
        status: 'open'
      };

      const docRef = await addDoc(
        collection(db, this.SUPPORT_REQUESTS_COLLECTION),
        supportRequestData
      );

      console.log('Support request submitted successfully with ID:', docRef.id);
      return docRef.id;
    } catch (error) {
      console.error('Error submitting support request:', error);
      throw new Error('Failed to submit support request. Please try again.');
    }
  }

  /**
   * Submit a feature request to Firestore
   */
  static async submitFeatureRequest(
    formData: Record<string, string>,
    userId: string,
    userEmail: string
  ): Promise<string> {
    try {
      const featureRequestData: FeatureRequestData = {
        title: formData.title,
        description: formData.description,
        useCase: formData.useCase,
        priority: formData.priority as FeatureRequestData['priority'],
        userId,
        userEmail,
        createdAt: serverTimestamp(),
        status: 'requested',
        votes: 1 // Initial vote from the requester
      };

      const docRef = await addDoc(
        collection(db, this.FEATURE_REQUESTS_COLLECTION),
        featureRequestData
      );

      console.log('Feature request submitted successfully with ID:', docRef.id);
      return docRef.id;
    } catch (error) {
      console.error('Error submitting feature request:', error);
      throw new Error('Failed to submit feature request. Please try again.');
    }
  }

  /**
   * Get all bug reports for a user
   */
  static async getUserBugReports(): Promise<BugReportData[]> {
    // Implementation for fetching user's bug reports if needed
    throw new Error('Method not implemented yet');
  }

  /**
   * Get all support requests for a user
   */
  static async getUserSupportRequests(): Promise<SupportRequestData[]> {
    // Implementation for fetching user's support requests if needed
    throw new Error('Method not implemented yet');
  }

  /**
   * Get all feature requests for a user
   */
  static async getUserFeatureRequests(): Promise<FeatureRequestData[]> {
    // Implementation for fetching user's feature requests if needed
    throw new Error('Method not implemented yet');
  }
} 