export interface UploadItem {
  id: string;
  file: File;
  preview: string;
  status: 'queued' | 'uploading' | 'validating' | 'accepted' | 'rejected';
  progress?: number; // Upload progress percentage (0-100)
  rejectionReason?: string;
  metadata?: {
    width: number;
    height: number;
  };
}

export interface Toast {
  id: string;
  message: string;
  type: 'error' | 'success' | 'info';
}

export interface AppState {
  uploads: Record<string, UploadItem>;
  toasts: Toast[];
}

export type AppAction =
  | { type: 'ADD_UPLOAD'; payload: { id: string; file: File; preview: string } }
  | { type: 'UPDATE_STATUS'; payload: { id: string; status: UploadItem['status']; rejectionReason?: string; metadata?: { width: number; height: number } } }
  | { type: 'UPDATE_PROGRESS'; payload: { id: string; progress: number } }
  | { type: 'REMOVE_UPLOAD'; payload: { id: string } }
  | { type: 'ADD_TOAST'; payload: Toast }
  | { type: 'REMOVE_TOAST'; payload: { id: string } };

export const initialState: AppState = {
  uploads: {},
  toasts: [],
};

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'ADD_UPLOAD':
      return {
        ...state,
        uploads: {
          ...state.uploads,
          [action.payload.id]: {
            id: action.payload.id,
            file: action.payload.file,
            preview: action.payload.preview,
            status: 'queued',
            progress: 0,
          },
        },
      };

    case 'UPDATE_STATUS':
      return {
        ...state,
        uploads: {
          ...state.uploads,
          [action.payload.id]: {
            ...state.uploads[action.payload.id],
            status: action.payload.status,
            rejectionReason: action.payload.rejectionReason,
            metadata: action.payload.metadata,
          },
        },
      };

    case 'UPDATE_PROGRESS':
      return {
        ...state,
        uploads: {
          ...state.uploads,
          [action.payload.id]: {
            ...state.uploads[action.payload.id],
            progress: action.payload.progress,
          },
        },
      };

    case 'REMOVE_UPLOAD':
      const { [action.payload.id]: removed, ...remainingUploads } = state.uploads;
      return {
        ...state,
        uploads: remainingUploads,
      };

    case 'ADD_TOAST':
      return {
        ...state,
        toasts: [...state.toasts, action.payload],
      };

    case 'REMOVE_TOAST':
      return {
        ...state,
        toasts: state.toasts.filter((t) => t.id !== action.payload.id),
      };

    default:
      return state;
  }
}
