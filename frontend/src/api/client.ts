import axios from 'axios';

const API_BASE_URL = '/api';

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

export interface ImageRecord {
  id: string;
  filename: string;
  status: 'pending' | 'accepted' | 'rejected';
  rejectionReason?: string;
  width?: number;
  height?: number;
  createdAt: string;
  updatedAt: string;
  signedUrl?: string;
}

export interface UploadResponse {
  id: string;
  status: string;
}

export interface PresignedUrlResponse {
  imageId: string;
  uploadUrl: string;
  expiresIn: number;
}

export interface StatusResponse {
  id: string;
  status: 'pending' | 'accepted' | 'rejected';
  rejectionReason?: string;
}

export const api = {
  /**
   * Request presigned URL for direct S3 upload
   */
  async requestUploadUrl(
    filename: string,
    contentType: string,
    fileSizeBytes: number
  ): Promise<PresignedUrlResponse> {
    const response = await apiClient.post<PresignedUrlResponse>('/images/upload-url', {
      filename,
      contentType,
      fileSizeBytes,
    });
    return response.data;
  },

  /**
   * Upload file directly to S3 using presigned URL
   */
  async uploadToS3(
    presignedUrl: string,
    file: File,
    onProgress?: (progress: number) => void
  ): Promise<void> {
    await axios.put(presignedUrl, file, {
      headers: {
        'Content-Type': file.type,
      },
      onUploadProgress: (progressEvent) => {
        if (progressEvent.total && onProgress) {
          const percentCompleted = Math.round(
            (progressEvent.loaded * 100) / progressEvent.total
          );
          onProgress(percentCompleted);
        }
      },
    });
  },

  /**
   * Notify backend that upload is complete
   */
  async completeUpload(imageId: string): Promise<UploadResponse> {
    const response = await apiClient.post<UploadResponse>('/images/complete-upload', {
      imageId,
    });
    return response.data;
  },

  /**
   * Get image status (for polling)
   */
  async getImageStatus(id: string): Promise<StatusResponse> {
    const response = await apiClient.get<StatusResponse>(`/images/${id}/status`);
    return response.data;
  },

  /**
   * Get full image record
   */
  async getImage(id: string): Promise<ImageRecord> {
    const response = await apiClient.get<ImageRecord>(`/images/${id}`);
    return response.data;
  },

  /**
   * Get list of images
   */
  async getImages(status?: string): Promise<ImageRecord[]> {
    const response = await apiClient.get<{ data: ImageRecord[] }>('/images', {
      params: { status, limit: 100 },
    });
    return response.data.data;
  },

  /**
   * Delete image
   */
  async deleteImage(id: string): Promise<void> {
    await apiClient.delete(`/images/${id}`);
  },
};
