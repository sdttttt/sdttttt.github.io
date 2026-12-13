'use client';

/** Headless UI Switch + 文字标签（草稿开关 / 只看草稿过滤） */

import { Switch } from '@headlessui/react';

export function Toggle(props: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <span className="inline-flex select-none items-center gap-2.5">
      <Switch
        checked={props.checked}
        onChange={props.onChange}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
          props.checked ? 'bg-indigo-600' : 'bg-slate-200 dark:bg-slate-700'
        }`}
      >
        <span
          className={`pointer-events-none inline-block size-3.5 rounded-full bg-white shadow-sm transition-transform ${
            props.checked ? 'translate-x-[19px]' : 'translate-x-[3px]'
          }`}
        />
      </Switch>
      <span className="text-sm text-slate-600 dark:text-slate-300">{props.label}</span>
    </span>
  );
}
