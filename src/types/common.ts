export interface BaseEntity {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserEntity extends BaseEntity {
  userId: string;
}

export interface StatusEntity {
  status: 'active' | 'paused' | 'completed' | 'draft';
}

export interface TimestampEntity {
  timestamp: number;
  date: string;
}

export interface PaginationParams {
  page: number;
  limit: number;
  offset: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}
