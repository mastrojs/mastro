declare function acquireVsCodeApi(): {
  postMessage(message: unknown): void;
};

interface GeneratedFile {
  outFilePath: string;
  output?: Uint8Array;
}

declare var _fs: {
  findFiles(pattern: string | string[]): Promise<string[]>;
  readdir(
    path: string,
    options: { withFileTypes: true },
  ): Promise<{ name: string; isDirectory(): boolean; isSymbolicLink(): boolean }[]>;
  readFile(path: string): Promise<Uint8Array>;
  readFile(path: string, options: { encoding: "utf8" }): Promise<string>;
};
