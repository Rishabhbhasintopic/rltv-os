import { systemBridge } from "./systemBridge";
import { v11Bridge } from "./v11Bridge";

type Edit = { op: "insert" | "backspace" | "enter"; text: string };
type Field = HTMLInputElement | HTMLTextAreaElement;

function focusedField(): Field | null {
  const target = document.activeElement;
  if (!document.hasFocus() || !(target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && /^(text|search|url|tel|email|number|password)$/.test(target.type)))) return null;
  return target.disabled || target.readOnly ? null : target;
}

function applyToField(target: Field, {op, text}: Edit) {
  if (op === "enter") {
    if (target.form) target.form.requestSubmit();
    else target.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
    return true;
  }
  let start = target.selectionStart ?? target.value.length;
  const end = target.selectionEnd ?? start;
  if (op === "backspace" && start === end) {
    start -= Array.from(target.value.slice(0, start)).pop()?.length || 0;
  }
  const insert = op === "insert" ? text : "";
  const value = target.value.slice(0, start) + insert + target.value.slice(end);
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target), "value")?.set;
  if (!setter || (target.maxLength >= 0 && value.length > target.maxLength)) return false;
  setter.call(target, value);
  if (target.selectionStart !== null) target.setSelectionRange(start + insert.length, start + insert.length);
  target.dispatchEvent(new Event("input", {bubbles: true}));
  return target.value === value;
}

export function listenForTyping(apply?: (edit: Edit) => void) {
  let mounted = true;
  const unsubscribe = systemBridge.onRawMessage(async msg => {
    if (msg?.type !== "PHONE_EDIT" || !msg.launcher || document.hidden ||
        !/^[\w-]{32}$/.test(msg.ticket)) return;
    const target = focusedField();
    if (!target && !apply) return;
    const edit = await v11Bridge.takePhoneEdit(msg.ticket);
    if (!edit) return;
    let applied = false;
    try {
      if (mounted && !document.hidden && document.hasFocus()) {
        if (apply) {
          apply(edit);
          applied = true;
        } else if (target && focusedField() === target) {
          applied = applyToField(target, edit);
        }
      }
    } finally {
      await v11Bridge.finishPhoneEdit(msg.ticket, edit.receipt, applied);
    }
  });
  return () => { mounted = false; unsubscribe(); };
}
