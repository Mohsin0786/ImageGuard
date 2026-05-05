import { UploadItem } from '../state/appReducer';

interface UploadQueueProps {
  uploads: Record<string, UploadItem>;
}

export function UploadQueue({ uploads }: UploadQueueProps) {
  const uploadList = Object.values(uploads);

  if (uploadList.length === 0) return null;

  const getStatusColor = (status: UploadItem['status']) => {
    switch (status) {
      case 'queued':
        return 'bg-zinc-600';
      case 'uploading':
        return 'bg-blue-500';
      case 'validating':
        return 'bg-yellow-500';
      case 'accepted':
        return 'bg-green-500';
      case 'rejected':
        return 'bg-red-500';
    }
  };

  const getStatusLabel = (status: UploadItem['status']) => {
    return status.charAt(0).toUpperCase() + status.slice(1);
  };

  return (
    <div className="w-full max-w-2xl mx-auto mt-8">
      <h2 className="text-xl font-semibold mb-4">Upload Queue</h2>
      <div className="space-y-3">
        {uploadList.map((upload) => (
          <div
            key={upload.id}
            className="bg-zinc-900 border border-zinc-800 rounded-lg p-4 flex items-center gap-4"
          >
            <img
              src={upload.preview}
              alt={upload.file.name}
              className="w-16 h-16 object-cover rounded"
            />
            <div className="flex-1">
              <div className="font-medium">{upload.file.name}</div>
              <div className="text-sm text-zinc-400">
                {(upload.file.size / 1024).toFixed(1)} KB
              </div>
            </div>
            <div className="flex items-center gap-2">
              {upload.status === 'validating' && (
                <div className="animate-spin w-4 h-4 border-2 border-yellow-500 border-t-transparent rounded-full" />
              )}
              <span
                className={`${getStatusColor(upload.status)} px-3 py-1 rounded-full text-xs font-medium`}
              >
                {getStatusLabel(upload.status)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
