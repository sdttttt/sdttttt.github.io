'use client';

/**
 * 破坏性操作确认对话框（Headless UI Dialog）：替换原生 confirm()。
 * 背景模糊 + 面板缩放淡入，Esc / 点背景 / 取消都走 onClose。
 */

import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Transition,
  TransitionChild,
} from '@headlessui/react';
import { Fragment, type ReactNode } from 'react';
import { btnDangerSolid, btnSecondary } from './ui.ts';

export function ConfirmDialog(props: {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Transition show={props.open} appear as={Fragment}>
      <Dialog as="div" className="relative z-50" onClose={props.onClose}>
        <TransitionChild
          as={Fragment}
          enter="ease-out duration-200"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-150"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm" />
        </TransitionChild>

        <div className="fixed inset-0 flex items-center justify-center p-4">
          <TransitionChild
            as={Fragment}
            enter="ease-out duration-200"
            enterFrom="scale-95 opacity-0"
            enterTo="scale-100 opacity-100"
            leave="ease-in duration-150"
            leaveFrom="scale-100 opacity-100"
            leaveTo="scale-95 opacity-0"
          >
            <DialogPanel
              className={
                'w-full max-w-md rounded-xl bg-white p-6 shadow-xl ring-1 ring-slate-900/5 dark:bg-slate-900 dark:ring-white/10'
              }
            >
              <DialogTitle className="text-base font-semibold text-slate-900 dark:text-white">
                {props.title}
              </DialogTitle>
              <div className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">
                {props.description}
              </div>
              <div className="mt-6 flex justify-end gap-3">
                <button className={btnSecondary} onClick={props.onClose}>
                  取消
                </button>
                <button
                  className={btnDangerSolid}
                  onClick={() => {
                    props.onConfirm();
                    props.onClose();
                  }}
                >
                  {props.confirmLabel ?? '删除'}
                </button>
              </div>
            </DialogPanel>
          </TransitionChild>
        </div>
      </Dialog>
    </Transition>
  );
}
