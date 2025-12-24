export interface AnalysisResult {
  fileName: string; // Original filename as fallback
  extractedTitle: string; // The title found in the image
  isLikeActive: boolean; // Pink thumb
  isCoinActive: boolean; // Pink coin
  isFavoriteActive: boolean; // Pink star
  isAllSelected: boolean; // Derived: all three are true
  error?: string;
}

export interface ProcessedImage {
  id: string;
  file: File;
  previewUrl: string;
  status: 'idle' | 'processing' | 'completed' | 'error';
  result?: AnalysisResult;
}

export enum FilterType {
  ALL = 'ALL',
  QUALIFIED = 'QUALIFIED', // All selected
  DISQUALIFIED = 'DISQUALIFIED' // Missing at least one
}