export declare const MAX_PAYLOAD_BYTES: number;
export declare const REQUIRED_COLLECTIONS: readonly string[];
export declare const COUNTED_COLLECTIONS: readonly string[];
export declare function validateWorkspaceJson(value: unknown): void;
export declare function countWorkspaceItems(value: string): number | null;
export declare function isDestructiveWipe(
  previousValue: string | null | undefined,
  nextValue: string,
): boolean;
