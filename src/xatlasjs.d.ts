declare module "xatlasjs" {
  export class Api {
    constructor(
      onLoad?: () => void,
      locateFile?: (path: string, dir: string) => string | Promise<string> | null | undefined,
      onProgress?: (mode: number, progress: number) => void
    );
  }
}

declare module "xatlasjs/dist/xatlas.js?raw" {
  const source: string;
  export default source;
}

declare module "xatlasjs/dist/node/api.mjs" {
  export const Api: (
    createXAtlasModule: (params?: Record<string, unknown>) => Promise<any>
  ) => new (
    onLoad?: () => void,
    locateFile?: (path: string, dir: string) => string | Promise<string> | null | undefined,
    onProgress?: (mode: number, progress: number) => void
  ) => any;
}
