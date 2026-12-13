/** 与 editor/server 对齐的 API 类型（本工具前后端同仓，直接镜像形状） */

export interface PostSummary {
  file: string;
  title: string;
  date: string;
  description: string;
  tags: string[];
  draft: boolean;
}

export interface PostDetail {
  file: string;
  meta: Record<string, unknown>;
  body: string;
}

export interface SaveResult {
  file: string;
  renamed: boolean;
}

export interface SavedImage {
  file: string;
  url: string;
}
