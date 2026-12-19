import { systemBridge } from "./systemBridge";
import { v11Bridge } from "./v11Bridge";

type Edit = { op: "insert" | "backspace" | "enter"; text: string };
type Field = HTMLInputElement | HTMLTextAreaElement;

function focusedField(): Field | null {
  const target = document.activeElement;
  if (!(target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && /^(text|search|url|tel|email|number|password)$/.test(target.type)))) return null;
  return target.disabled || target.readOnly ? null : target;
}

function applyToField(target: Field, {op, text}: Edit) {
  if (op === "enter") {
    if (target.form) target.form.requestSubmit();
    else target.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
    return;
  }
  let start = target.selectionStart ?? target.value.length;
  const end = target.selectionEnd ?? start;
  if (op === "backspace" && start === end) {
    start -= Array.from(target.value.slice(0, start)).pop()?.length || 0;
  }
  const insert = op === "insert" ? text : "";
  const value = target.value.slice(0, start) + insert + target.value.slice(end);
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target), "value")?.set;
  setter?.call(target, target.maxLength < 0 ? value : value.slice(0, target.maxLength));
  if (target.selectionStart !== null) target.setSelectionRange(start + insert.length, start + insert.length);
  target.dispatchEvent(new Event("input", {bubbles: true}));
}

export function listenForTyping(apply?: (edit: Edit) => void) {
  return systemBridge.onRawMessage(async msg => {
    if (msg?.type !== "PHONE_EDIT" || !msg.launcher || document.hidden ||
        !/^[\w-]{32}$/.test(msg.ticket)) return;
    const target = focusedField();
    if (!target && !apply) return;
    const edit = await v11Bridge.takePhoneEdit(msg.ticket);
    if (!edit || document.hidden) return;
    if (apply) apply(edit);
    else if (target && focusedField() === target) applyToField(target, edit);
  });
}
