// Where the guide is read: the pages of docs/guide, as the website shows them.
export type GuidePage = "backups" | "connect" | "export" | "notes" | "other-apps" | "phone" | "where-it-runs";

export const guide = (page: GuidePage): string => `https://agnti.ai/docs/${page}`;
