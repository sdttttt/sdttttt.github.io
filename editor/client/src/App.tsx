/** 应用外壳：列表 ↔ 编辑两个视图（无路由库，状态切换） */

import { createSignal, Show } from 'solid-js';
import { PostList } from './views/PostList.tsx';
import { Editor } from './views/Editor.tsx';

/** 编辑视图对象每次切换都新建（Show keyed 按身份重建编辑器，改文件名即换新实例） */
type EditView = { file: string };

export function App() {
  const [editing, setEditing] = createSignal<EditView | false>(false);

  return (
    <Show when={editing()} keyed fallback={<PostList onOpen={(file) => setEditing({ file })} onChanged={() => {}} />}>
      {(view) => (
        <Editor
          file={view.file}
          onBack={() => setEditing(false)}
          onRenamed={(file) => setEditing({ file })}
          onDeleted={() => setEditing(false)}
        />
      )}
    </Show>
  );
}
