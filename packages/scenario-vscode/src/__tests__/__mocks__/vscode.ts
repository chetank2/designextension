export const workspace = {
  findFiles: async () => [],
  fs: {
    writeFile: () => Promise.resolve(),
    readFile: () => Promise.resolve(Buffer.from("{}")),
  },
  openTextDocument: () => Promise.resolve({}),
  createFileSystemWatcher: () => ({
    onDidChange: () => ({ dispose: () => {} }),
    onDidCreate: () => ({ dispose: () => {} }),
    onDidDelete: () => ({ dispose: () => {} }),
    dispose: () => {},
  }),
  workspaceFolders: [{ uri: { fsPath: "/mock-workspace" } }],
};
export const window = {
  showInformationMessage: async () => undefined,
  showErrorMessage: async () => undefined,
  showOpenDialog: () => Promise.resolve(undefined),
  createWebviewPanel: () => ({
    webview: {
      html: "",
      onDidReceiveMessage: () => ({ dispose: () => {} }),
      postMessage: () => Promise.resolve(true),
    },
    title: "",
    dispose: () => {},
  }),
  showTextDocument: () => Promise.resolve(),
};
export const Uri = { file: (p: string) => ({ fsPath: p, scheme: "file" }) };
export const env = {
  clipboard: {
    writeText: () => Promise.resolve(),
    readText: () => Promise.resolve(""),
  },
};
export enum ViewColumn {
  One = 1,
  Two = 2,
  Three = 3,
}
export const TreeItem = class {};
export const TreeItemCollapsibleState = { None: 0, Collapsed: 1, Expanded: 2 };
export const EventEmitter = class {
  event = () => {};
  fire() {}
};
export const ThemeIcon = class {
  constructor(public id: string) {}
};
