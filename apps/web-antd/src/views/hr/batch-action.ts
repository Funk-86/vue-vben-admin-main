import { Modal, message } from 'ant-design-vue';

export function toCheckedIds(keys: (number | string)[]): number[] {
  return keys.map(Number).filter((n) => !Number.isNaN(n));
}

type BatchOptions = {
  title: string;
  content: string;
  ids: number[];
  run: (id: number) => Promise<unknown>;
  onDone?: () => void | Promise<void>;
  successMessage?: (ok: number, fail: number) => string;
};

/** Confirm then run single-item API for each selected id */
export function confirmBatchAction(options: BatchOptions) {
  if (options.ids.length === 0) {
    message.warning('请先勾选数据');
    return;
  }
  Modal.confirm({
    title: options.title,
    content: options.content,
    okText: '确认',
    cancelText: '取消',
    async onOk() {
      let ok = 0;
      let fail = 0;
      for (const id of options.ids) {
        try {
          await options.run(id);
          ok++;
        } catch {
          fail++;
        }
      }
      if (ok > 0) {
        message.success(
          options.successMessage?.(ok, fail) ??
            (fail > 0 ? `成功 ${ok} 条，失败 ${fail} 条` : `已处理 ${ok} 条`),
        );
      } else {
        message.error('操作全部失败');
      }
      await options.onDone?.();
    },
  });
}