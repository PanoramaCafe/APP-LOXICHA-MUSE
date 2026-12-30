export const BUILD_VERSION_PLACEHOLDER: string;
export function computeBuildVersion(
  files: { name: string; content: string | Buffer | Uint8Array }[],
): string;
export function renderServiceWorker(template: string, version: string): string;
