export type DocumentFile = {
  path: string;
  name: string;
  content: string;
  /**
   * Present for image assets stored in the project. `data` is base64-encoded
   * bytes and `content` is unused (always ''). Documents never set this field.
   */
  image?: {
    mime: string;
    data: string;
  };
};

export type WorkspaceState = {
  files: DocumentFile[];
  selectedPath: string | null;
};
