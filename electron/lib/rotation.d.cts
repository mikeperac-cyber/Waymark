export declare const RECENT_KEEP: number;
export declare const DAILY_KEEP_DAYS: number;
export declare const PRE_WIPE_MARKER: string;
export interface SnapshotFile {
  name: string;
  mtime: number;
}
export declare function isSnapshotName(name: unknown): boolean;
export declare function backupFileName(stamp: string, exists: (name: string) => boolean): string;
export declare function preWipeFileName(stamp: string, exists: (name: string) => boolean): string;
export declare function selectBackupsToDelete(
  snapshots: SnapshotFile[],
  now?: number,
  options?: { recentKeep?: number; dailyKeepDays?: number },
): SnapshotFile[];
