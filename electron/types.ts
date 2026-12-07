export type DownloadStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type SecurityMode = 'standard' | 'mooshtaba';

export type RiskLevel = 'low' | 'medium' | 'high';

export interface DownloadSegment {
  index: number;
  start: number;
  end: number;
  downloaded: number;
  done?: boolean;
}

export interface DownloadItem {
  id: string;
  url: string;
  filename: string;
  savePath: string;
  category: string;
  totalSize: number;
  downloadedSize: number;
  status: DownloadStatus;
  connections: number;
  speed: number; // bytes/sec
  eta: number; // seconds
  segments: DownloadSegment[];
  createdAt: number;
  updatedAt: number;
  error?: string;
  sourceDomain?: string;
  mimeType?: string;
  supportsRange?: boolean;
  risk?: RiskLevel;
  riskReasons?: string[];
}

export interface Settings {
  theme: 'dark' | 'light' | 'system';
  maxConnections: number;
  maxConcurrentDownloads: number;
  globalSpeedLimit: number; // 0 = unlimited, bytes/sec
  defaultSavePath: string;
  searchEngine: string;
  clipboardMonitoring: boolean;
  reducedMotion: boolean;
  securityMode: SecurityMode;
}

export interface TabInfo {
  id: string;
  url: string;
  title: string;
  favicon?: string;
  isLoading: boolean;
  isPrivate: boolean;
}

export interface ExtensionUi {
  popup?: string;
  width?: number;
  height?: number;
}

export interface ExtensionManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  author?: string;
  permissions: string[];
  main?: string;
  styles?: string;
  icon?: string;
  /** Declares an optional Chrome-style toolbar popup. */
  ui?: ExtensionUi;
}

export interface InstalledExtension {
  id: string;
  manifest: ExtensionManifest;
  path: string;
  enabled: boolean;
  installedAt: number;
  /** Permissions explicitly approved by the user. */
  grants?: string[];
}

export interface PopupRequest {
  id: string;
  anchor?: { x: number; y: number; width: number; height: number };
}

export interface PopupOpenResult {
  ok: boolean;
  error?: string;
}
