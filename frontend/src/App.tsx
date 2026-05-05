import { useReducer } from 'react';
import { appReducer, initialState } from './state/appReducer';
import { api } from './api/client';
import { UploadZone } from './components/UploadZone';
import { ResultsPanel } from './components/ResultsPanel';
import { ToastNotification } from './components/ToastNotification';

function App() {
  const [state, dispatch] = useReducer(appReducer, initialState);

  const addToast = (message: string, type: 'error' | 'success' | 'info') => {
    const id = Math.random().toString(36).substr(2, 9);
    dispatch({
      type: 'ADD_TOAST',
      payload: { id, message, type },
    });
  };

  const handleFilesSelected = async (files: File[]) => {
    // Upload all files in parallel using presigned URLs
    const uploadPromises = files.map(async (file) => {
      // Declare tempId outside try-catch so it's accessible in catch block
      const preview = URL.createObjectURL(file);
      const tempId = Math.random().toString(36).substr(2, 9);
      
      try {
        // Add to upload queue
        dispatch({
          type: 'ADD_UPLOAD',
          payload: { id: tempId, file, preview },
        });

        // Update status to uploading
        dispatch({
          type: 'UPDATE_STATUS',
          payload: { id: tempId, status: 'uploading' },
        });

        // Step 1: Request presigned URL from backend
        const { imageId, uploadUrl } = await api.requestUploadUrl(
          file.name,
          file.type,
          file.size
        );

        // Step 2: Upload directly to S3 with progress tracking
        await api.uploadToS3(uploadUrl, file, (progress) => {
          dispatch({
            type: 'UPDATE_PROGRESS',
            payload: { id: tempId, progress },
          });
        });

        // Step 3: Notify backend that upload is complete
        const response = await api.completeUpload(imageId);
        
        // Upload complete - change status to validating (removes from sidebar, shows in grid)
        dispatch({
          type: 'UPDATE_STATUS',
          payload: { id: tempId, status: 'validating' },
        });

        // Start polling for status
        pollStatus(tempId, response.id);
      } catch (error: any) {
        console.error('Upload failed', error);
        addToast(
          error.response?.data?.error || `Upload failed for ${file.name}`,
          'error'
        );
        // Remove failed upload from sidebar
        dispatch({
          type: 'REMOVE_UPLOAD',
          payload: { id: tempId },
        });
      }
    });

    // Wait for all uploads to start (but don't wait for validation)
    await Promise.allSettled(uploadPromises);
  };

  const pollStatus = async (tempId: string, realId: string) => {
    const maxAttempts = 60; // Poll for up to 2 minutes
    let attempts = 0;

    const poll = async () => {
      try {
        const status = await api.getImageStatus(realId);
        
        // Map API status to frontend status
        const frontendStatus = status.status === 'pending' ? 'validating' : status.status;
        
        dispatch({
          type: 'UPDATE_STATUS',
          payload: {
            id: tempId,
            status: frontendStatus,
            rejectionReason: status.rejectionReason,
          },
        });

        // Stop polling if terminal state reached
        if (status.status === 'accepted' || status.status === 'rejected') {
          if (status.status === 'accepted') {
            addToast('Image accepted!', 'success');
          } else {
            addToast(`Image rejected: ${status.rejectionReason}`, 'error');
          }
          
          // Trigger a refresh of the results panel after a short delay
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent('upload-complete'));
          }, 500);
          
          return;
        }

        // Continue polling
        attempts++;
        if (attempts < maxAttempts) {
          setTimeout(poll, 2000); // Poll every 2 seconds
        }
      } catch (error) {
        console.error('Status poll failed', error);
      }
    };

    poll();
  };

  const isProcessing = Object.values(state.uploads).some(
    (upload) => upload.status === 'uploading' || upload.status === 'validating'
  );

  return (
    <div className="min-h-screen bg-white text-zinc-900">
      <ToastNotification
        toasts={state.toasts}
        onRemove={(id) => dispatch({ type: 'REMOVE_TOAST', payload: { id } })}
      />

      {/* Header */}
      <header className="border-b border-zinc-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-orange-500 rounded-lg flex items-center justify-center text-white font-bold">
              A
            </div>
            <span className="font-semibold text-lg">ImageGuard</span>
          </div>
          
          {/* Progress bar */}
          {/* <div className="flex-1 max-w-md mx-8">
            <div className="h-2 bg-zinc-200 rounded-full overflow-hidden">
              <div 
                className="h-full bg-gradient-to-r from-red-500 via-orange-500 to-yellow-500 transition-all duration-500"
                style={{ 
                  width: `${Object.values(state.uploads).filter(u => u.status === 'accepted' || u.status === 'rejected').length / Math.max(Object.values(state.uploads).length, 1) * 100}%` 
                }}
              />
            </div>
          </div> */}

          {/* <button className="text-zinc-400 hover:text-zinc-600">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button> */}
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-6 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Left sidebar - Upload section */}
          <div className="lg:col-span-1">
            {/* <button className="flex items-center gap-2 text-zinc-600 hover:text-zinc-900 mb-6">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
              Back
            </button> */}

            <div className="bg-white rounded-lg border border-zinc-200 p-6">
              <div className="w-12 h-12 bg-orange-100 rounded-full flex items-center justify-center mb-4">
                <svg className="w-6 h-6 text-orange-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
              </div>

              <h1 className="text-2xl font-bold mb-2">Upload photos</h1>
              <p className="text-zinc-600 text-sm mb-6">
                Now the fun begins! Select at least <strong>6 of your best photos</strong>. Uploading a mix of close-ups, selfies and mid-range shots can help the AI better capture your face and body type.
              </p>

              <UploadZone onFilesSelected={handleFilesSelected} disabled={isProcessing} />
              
              {/* Upload Progress List - Only show uploading items */}
              {Object.values(state.uploads).filter(u => u.status === 'uploading').length > 0 && (
                <div className="mt-6">
                  <h3 className="text-sm font-semibold text-zinc-900 mb-3">Upload Progress</h3>
                  <div className="space-y-3">
                    {Object.values(state.uploads)
                      .filter(upload => upload.status === 'uploading')
                      .map((upload) => (
                      <div key={upload.id} className="bg-white rounded-lg border border-zinc-200 p-3">
                        <div className="flex items-start justify-between mb-2">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-zinc-900 truncate">{upload.file.name}</p>
                            <p className="text-xs text-zinc-500 mt-0.5">
                              Uploading... {upload.progress || 0}%
                            </p>
                          </div>
                          <div className="ml-2">
                            <svg className="w-4 h-4 animate-spin text-orange-500" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg>
                          </div>
                        </div>
                        
                        {/* Progress bar for uploading */}
                        <div className="w-full bg-zinc-200 rounded-full h-1.5">
                          <div 
                            className="bg-orange-500 h-1.5 rounded-full transition-all duration-300"
                            style={{ width: `${upload.progress || 0}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right section - Results */}
          <div className="lg:col-span-2">
            <ResultsPanel hasActiveUploads={isProcessing} processingUploads={Object.values(state.uploads)} />
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
