export interface UserDataLocation {
  dir: string;
  portable: boolean;
  overridden: boolean;
}
export declare function resolveUserData(
  defaultDir: string,
  env?: Record<string, string | undefined>,
): UserDataLocation;
