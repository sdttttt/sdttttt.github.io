/** 与 editor/lib API 路由对齐的数据形状（前后端同仓，直接镜像） */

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
