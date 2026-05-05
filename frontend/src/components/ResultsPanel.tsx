import { useEffect, useState } from 'react';
import { api, ImageRecord } from '../api/client';

interface ImageWithUrl extends ImageRecord {
  signedUrl?: string;
  fileSizeBytes?: number;
}

interface UploadItem {
  id: string;
  file: File;
  preview: string;
  status: 'queued' | 'uploading' | 'validating' | 'accepted' | 'rejected';
  progress?: number;
  rejectionReason?: string;
}

interface ResultsPanelProps {
  hasActiveUploads: boolean;
  processingUploads: UploadItem[];
}

export function ResultsPanel({ hasActiveUploads, processingUploads }: ResultsPanelProps) {
  const [accepted, setAccepted] = useState<ImageWithUrl[]>([]);
  const [rejected, setRejected] = useState<ImageWithUrl[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [selectedImage, setSelectedImage] = useState<ImageWithUrl | null>(null);

  useEffect(() => {
    loadResults();
    
    // Listen for upload completion events
    const handleUploadComplete = () => {
      loadResults();
    };
    window.addEventListener('upload-complete', handleUploadComplete);
    
    // Only auto-refresh if there are active uploads
    if (hasActiveUploads) {
      const interval = setInterval(loadResults, 5000);
      return () => {
        clearInterval(interval);
        window.removeEventListener('upload-complete', handleUploadComplete);
      };
    }
    
    return () => {
      window.removeEventListener('upload-complete', handleUploadComplete);
    };
  }, [hasActiveUploads]);

  const loadResults = async () => {
    try {
      const [acceptedImages, rejectedImages] = await Promise.all([
        api.getImages('accepted'),
        api.getImages('rejected'),
      ]);

      // Fetch signed URLs for accepted images
      const acceptedWithUrls = await Promise.all(
        acceptedImages.map(async (img) => {
          try {
            const details = await api.getImage(img.id);
            return { ...img, signedUrl: details.signedUrl };
          } catch (error: any) {
            // Silently skip if image was deleted or not found
            if (error.response?.status === 404) {
              return null;
            }
            console.error(`Failed to fetch URL for ${img.id}`, error);
            return img;
          }
        })
      );

      // Fetch signed URLs for rejected images too
      const rejectedWithUrls = await Promise.all(
        rejectedImages.map(async (img) => {
          try {
            const details = await api.getImage(img.id);
            return { ...img, signedUrl: details.signedUrl };
          } catch (error: any) {
            // Silently skip if image was deleted or not found
            if (error.response?.status === 404) {
              return null;
            }
            console.error(`Failed to fetch URL for ${img.id}`, error);
            return img;
          }
        })
      );

      // Filter out null values (deleted images)
      setAccepted(acceptedWithUrls.filter((img): img is ImageWithUrl => img !== null));
      setRejected(rejectedWithUrls.filter((img): img is ImageWithUrl => img !== null));
    } catch (error) {
      console.error('Failed to load results', error);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this image?')) {
      return;
    }

    setDeleting(id);
    try {
      await api.deleteImage(id);
      // Remove from local state immediately
      setAccepted((prev) => prev.filter((img) => img.id !== id));
      setRejected((prev) => prev.filter((img) => img.id !== id));
      if (selectedImage?.id === id) {
        setSelectedImage(null);
      }
    } catch (error) {
      console.error('Failed to delete image', error);
      alert('Failed to delete image. Please try again.');
    } finally {
      setDeleting(null);
    }
  };

  if (loading) {
    return (
      <div className="text-center py-12">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-orange-500"></div>
        <p className="mt-3 text-zinc-600">Loading images...</p>
      </div>
    );
  }

  // Filter processing uploads (uploading or validating)
  const processingItems = processingUploads.filter(
    (upload) => upload.status === 'uploading' || upload.status === 'validating'
  );

  if (accepted.length === 0 && rejected.length === 0 && processingItems.length === 0) {
    return (
      <div className="bg-zinc-50 rounded-xl border-2 border-dashed border-zinc-300 p-12 text-center">
        <div className="text-6xl mb-4">📸</div>
        <p className="text-lg text-zinc-600">Upload your first images to see results</p>
      </div>
    );
  }

  const totalImages = accepted.length + rejected.length + processingItems.length;

  return (
    <>
      <div className="w-full">
        {/* Header with count */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-xl font-bold text-zinc-900">Uploaded Images</h2>
            <p className="text-sm text-zinc-600 mt-1">
              {accepted.length} of {totalImages} images accepted
              {processingItems.length > 0 && ` • ${processingItems.length} processing`}
            </p>
          </div>
          <div className="flex items-center gap-2 text-sm text-zinc-600">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span>{accepted.length} / {totalImages}</span>
          </div>
        </div>

        {/* Progress indicator */}
        <div className="mb-6">
          <div className="h-2 bg-zinc-200 rounded-full overflow-hidden">
            <div 
              className="h-full bg-green-500 transition-all duration-500"
              style={{ width: `${totalImages > 0 ? (accepted.length / totalImages) * 100 : 0}%` }}
            />
          </div>
        </div>
        
        {/* Processing Images Section - Only show validating images */}
        {processingItems.filter(u => u.status === 'validating').length > 0 && (
          <div className="mb-8">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-zinc-900">Validating</h3>
            </div>
            <p className="text-sm text-zinc-600 mb-4">
              Running validation checks (blur, face, duplicate detection)...
            </p>
            
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {processingItems.filter(u => u.status === 'validating').map((upload) => (
                <div
                  key={upload.id}
                  className="relative bg-white rounded-xl overflow-hidden border-2 border-orange-200 aspect-square"
                >
                  {/* Blurred preview image (lazy loading effect) */}
                  <img
                    src={upload.preview}
                    alt={upload.file.name}
                    className="w-full h-full object-cover blur-sm scale-105 transition-all duration-300"
                    style={{ filter: 'blur(8px)' }}
                  />
                  
                  {/* Subtle overlay with spinner badge */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent flex items-end justify-center p-4">
                    <div className="bg-white/95 backdrop-blur-sm rounded-full px-4 py-2 flex items-center gap-2 shadow-lg">
                      <svg className="w-4 h-4 animate-spin text-orange-500" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                      <span className="text-xs font-medium text-zinc-900">
                        Validating
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        
        {/* Accepted Images Section */}
        {accepted.length > 0 && (
          <div className="mb-8">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-zinc-900">Accepted Photos</h3>
              {/* <button className="text-zinc-400 hover:text-zinc-600">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button> */}
            </div>
            <p className="text-sm text-zinc-600 mb-4">
              These images passed our scoring test and will be used to generate your AI photos.
            </p>
            
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {accepted.map((image) => (
                <div
                  key={image.id}
                  className="group relative bg-white rounded-xl overflow-hidden border border-zinc-200 hover:border-zinc-300 transition-all cursor-pointer aspect-square"
                  onClick={() => setSelectedImage(image)}
                >
                  {image.signedUrl ? (
                    <img
                      src={image.signedUrl}
                      alt={image.filename}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-zinc-100">
                      <svg className="w-12 h-12 text-zinc-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                    </div>
                  )}
                  
                  {/* Delete button - top right corner */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(image.id);
                    }}
                    disabled={deleting === image.id}
                    className="absolute top-2 right-2 w-8 h-8 bg-white/90 hover:bg-white rounded-lg flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-sm disabled:opacity-50"
                    title="Delete image"
                  >
                    {deleting === image.id ? (
                      <svg className="w-4 h-4 animate-spin text-zinc-600" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                    ) : (
                      <svg className="w-4 h-4 text-zinc-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Rejected Images Section */}
        {rejected.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-zinc-900">Rejected Photos</h3>
              <button className="text-zinc-400 hover:text-zinc-600">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button>
            </div>
            <p className="text-sm text-zinc-600 mb-4">
              These images did not pass validation. Hover to see the reason.
            </p>
            
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {rejected.map((image) => (
                <div
                  key={image.id}
                  className="group relative bg-zinc-50 rounded-xl overflow-hidden border-2 border-red-200 hover:border-red-300 transition-all aspect-square cursor-pointer"
                  title={image.rejectionReason || 'Rejected'}
                  onClick={() => setSelectedImage(image)}
                >
                  {/* Show actual image if available */}
                  {image.signedUrl ? (
                    <img
                      src={image.signedUrl}
                      alt={image.filename}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    /* Placeholder if no image */
                    <div className="w-full h-full flex flex-col items-center justify-center p-4">
                      <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center mb-3">
                        <svg className="w-6 h-6 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </div>
                      <p className="text-xs text-zinc-900 font-medium text-center truncate w-full px-2">
                        {image.filename}
                      </p>
                    </div>
                  )}

                  {/* Hover overlay with rejection reason */}
                  <div className="absolute inset-0 bg-red-500/95 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center p-4">
                    <svg className="w-10 h-10 text-white mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                    </svg>
                    <p className="text-white text-sm font-semibold text-center mb-2">Rejected</p>
                    {image.rejectionReason && (
                      <p className="text-white text-xs text-center leading-relaxed">
                        {image.rejectionReason}
                      </p>
                    )}
                    {image.width && image.height && (
                      <p className="text-white/80 text-xs mt-2">
                        {image.width} × {image.height}
                      </p>
                    )}
                  </div>

                  {/* Delete button */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(image.id);
                    }}
                    disabled={deleting === image.id}
                    className="absolute top-2 right-2 w-8 h-8 bg-white/90 hover:bg-white rounded-lg flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-sm disabled:opacity-50 z-10"
                    title="Delete image"
                  >
                    {deleting === image.id ? (
                      <svg className="w-4 h-4 animate-spin text-zinc-600" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                    ) : (
                      <svg className="w-4 h-4 text-zinc-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Image Preview Modal */}
      {selectedImage && (
        <div
          className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4"
          onClick={() => setSelectedImage(null)}
        >
          <div className="relative w-full h-full max-w-6xl flex flex-col">
            {/* Close button */}
            <button
              onClick={() => setSelectedImage(null)}
              className="absolute -top-2 right-0 text-white hover:text-zinc-300 transition-colors z-10"
            >
              <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>

            {/* Image container - takes most of the space */}
            <div className="flex-1 flex items-center justify-center min-h-0 mb-4 mt-12">
              {selectedImage.signedUrl && (
                <img
                  src={selectedImage.signedUrl}
                  alt={selectedImage.filename}
                  className="max-w-full max-h-full object-contain rounded-xl"
                  onClick={(e) => e.stopPropagation()}
                />
              )}
            </div>

            {/* Image info - fixed height at bottom */}
            <div className="flex-shrink-0 bg-black/90 backdrop-blur-sm p-4 rounded-xl pointer-events-none">
              <h3 className="text-white text-lg font-semibold mb-2">{selectedImage.filename}</h3>
              <div className="flex items-center gap-3 text-zinc-300 text-sm">
                <span>{selectedImage.width} × {selectedImage.height}</span>
                {selectedImage.fileSizeBytes && (
                  <>
                    <span>•</span>
                    <span>{(selectedImage.fileSizeBytes / 1024 / 1024).toFixed(2)} MB</span>
                  </>
                )}
                <span>•</span>
                <span>{new Date(selectedImage.createdAt).toLocaleDateString()}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
