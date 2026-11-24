export interface DiagnosticsInfo {
  appVersion: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  portable: boolean;
  overridden: boolean;
  userDataDir: string;
  dataFile: string;
  dataSize: number | null;
  dataModifiedAt: string | null;
  itemCount: number | null;
  snapshots: number;
  snapshotBytes: number;
  newestSnapshotAt: string | null;
  lastWriteAt: string | null;
}
export declare function formatDiagnostics(info: DiagnosticsInfo): string;
export declare function formatBytes(bytes: number | null): string;
