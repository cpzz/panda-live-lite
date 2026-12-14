import { t } from "../i18n";
import { confirmStore, type ConfirmTone } from "./confirm";

export interface ConfirmDialogRequest {
  message: string;
  detail?: string;
  title?: string;
  buttons?: string[];
  defaultId?: number;
  cancelId?: number;
  danger?: boolean;
  alert?: boolean;
}

export interface ConfirmDialogOptions {
  title?: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

type ConfirmDialogHandler = (request: ConfirmDialogRequest) => Promise<number | null>;

/** Bridge editor confirmations to the in-app `confirmStore` dialog host. */
async function confirmStoreHandler(request: ConfirmDialogRequest): Promise<number | null> {
  const labels = request.buttons?.map((label, index) => label || t(index === 0 ? "确定" : "取消"))
    ?? [t("确定"), ...(request.alert ? [] : [t("取消")])];
  const defaultId = request.defaultId ?? 0;
  const cancelId = request.cancelId ?? labels.length - 1;
  const tone: ConfirmTone = request.danger ? "warning" : "question";
  const choice = await confirmStore.ask({
    title: request.title ?? t("确认"),
    message: request.message,
    buttons: labels,
    defaultButton: labels[defaultId] ?? labels[0] ?? "",
    tone,
  });
  const index = labels.indexOf(choice);
  return index >= 0 ? index : cancelId;
}

let handler: ConfirmDialogHandler | null = confirmStoreHandler;
let queue: Promise<unknown> = Promise.resolve();
let active = false;

export function hasPendingConfirmDialog(): boolean {
  return active;
}

export function setConfirmDialogHandler(next: ConfirmDialogHandler | null): void {
  handler = next ?? confirmStoreHandler;
}

export function requestConfirm(request: ConfirmDialogRequest): Promise<number | null> {
  const result = queue.then(async () => {
    if (!handler) throw new Error("Confirm dialog host is not ready");
    active = true;
    try {
      return await handler(request);
    } finally {
      active = false;
    }
  });
  queue = result.catch(() => undefined);
  return result;
}

export async function confirmDialog(message: string, options: ConfirmDialogOptions = {}): Promise<boolean> {
  const result = await requestConfirm({
    message,
    title: options.title,
    buttons: options.confirmText || options.cancelText
      ? [options.confirmText ?? "", options.cancelText ?? ""]
      : undefined,
    defaultId: 0,
    cancelId: 1,
    danger: options.danger,
  });
  return result === 0;
}

export async function alertDialog(message: string, title?: string): Promise<void> {
  await requestConfirm({
    message,
    title,
    buttons: undefined,
    defaultId: 0,
    cancelId: 0,
    alert: true,
  });
}
