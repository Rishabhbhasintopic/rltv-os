import { listenForTyping } from "../services/phoneTyping";
import React, { useState, useEffect } from "react";
import { Delete, Eye, EyeOff, Search, Check, X } from "lucide-react";

export type KeyboardLayoutMode = "QWERTY" | "NUMERIC" | "SYMBOLS";
export type InputFieldCategory =
  | "text"
  | "email"
  | "password"
  | "ssh-password"
  | "wifi-password"
  | "url"
  | "search"
  | "username";

export interface OnScreenKeyboardProps {
  visible: boolean;
  label: string;
  placeholder?: string;
  fieldType: InputFieldCategory;
  initialValue: string;
  targetAppName?: string;
  dockPosition?: "bottom" | "top";
  theme?: "light" | "dark";
  onCommit: (value: string, action: "done" | "search") => void;
  onCancel: () => void;
  onValueChange?: (value: string) => void;
}

const QWERTY_ROWS: string[][] = [
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "@", ".com"],
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p", "-", "_"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l", ".", "/", ".in"],
  ["z", "x", "c", "v", "b", "n", "m", ",", "?", "!", "₹", ":"]
];

const NUMERIC_ROWS: string[][] = [
  ["1", "2", "3", "+", "-", ":"],
  ["4", "5", "6", ".", "/", "@"],
  ["7", "8", "9", "_", "#", "*"],
  ["0", "00", "+91", "₹", "%", "="]
];

const SYMBOLS_ROWS: string[][] = [
  ["!", "@", "#", "$", "%", "^", "&", "*", "(", ")", "_", "+"],
  ["-", "=", "{", "}", "[", "]", "|", "\\", ":", ";", "\"", "\x27"],
  ["<", ">", "?", "/", "~", "`", "₹", "€", "£", "©", "®", "•"],
  [".com", ".org", ".in", ".net", "https://", "http://", "www.", "://", "&", "?", "=", "#"]
];

export const OnScreenKeyboard: React.FC<OnScreenKeyboardProps> = ({
  visible,
  label,
  placeholder = "Type using remote...",
  fieldType,
  initialValue,
  dockPosition = "bottom",
  theme = "light",
  onCommit,
  onCancel,
  onValueChange
}) => {
  const [value, setValue] = useState<string>(initialValue || "");
  const [layout, setLayout] = useState<KeyboardLayoutMode>("QWERTY");
  const [shift, setShift] = useState<boolean>(false);
  const [capsLock, setCapsLock] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState<boolean>(false);

  const ssh = fieldType === "ssh-password";
  const isPasswordType = ssh || fieldType === "password" || fieldType === "wifi-password";

  useEffect(() => {
    if (visible) {
      setValue(initialValue || "");
      setShowPassword(false);
    }
  }, [visible, initialValue]);

  useEffect(() => {
    if (!visible || fieldType === "ssh-password") return;
    return listenForTyping(({op, text}) => {
      if (op === "enter") {
        onCommit(value, fieldType === "search" ? "search" : "done");
        return;
      }
      const next = op === "insert" ? value + text : Array.from(value).slice(0, -1).join("");
      setValue(next);
      onValueChange?.(next);
    });
  }, [visible, value, fieldType, onCommit, onValueChange]);

  if (!visible) return null;

  const updateText = (next: string) => {
    setValue(next);
    if (onValueChange) onValueChange(next);
  };

  const handleCharKey = (rawChar: string) => {
    let out = rawChar;
    if (rawChar.length === 1 && /[a-z]/i.test(rawChar)) {
      out = shift || capsLock ? rawChar.toUpperCase() : rawChar.toLowerCase();
    }
    updateText(value + out);
    if (shift && !capsLock) setShift(false);
  };

  const activeRows =
    layout === "QWERTY" ? QWERTY_ROWS : layout === "NUMERIC" ? NUMERIC_ROWS : SYMBOLS_ROWS;

  const displayedText = isPasswordType && !showPassword ? "•".repeat(value.length) : value;

  return (
    <div
      data-testid="rltv-osk-overlay"
      aria-label="RL TV On-Screen Keyboard"
      className={`fixed inset-x-0 z-50 px-8 py-4 flex justify-center animate-osk-up ${
        dockPosition === "top" ? "top-4" : "bottom-4"
      }`}
    >
      <div className="w-full max-w-5xl rounded-[2rem] bg-white backdrop-blur-2xl border border-white/90 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.28)] p-5 text-zinc-900">
        <div className="flex items-center justify-between gap-4 mb-3">
          <div className="text-base font-semibold text-zinc-900">{label}</div>
          <div className="text-xs text-zinc-500">Arrows to move • OK to type • Back to close</div>
        </div>

        {ssh && <div role="status" className="mb-3 text-sm font-semibold text-indigo-800">
          Phone typing is off for SSH passwords. Use the arrows and OK on the TV keyboard.
        </div>}
        <div className="flex items-center justify-between gap-4 mb-4 px-5 py-3 rounded-2xl bg-zinc-100/90 border border-zinc-200/80">
          <div className="flex-1 overflow-hidden">
            {value.length > 0 ? (
              <div data-testid="osk-input-preview" className="text-xl font-medium text-zinc-950 truncate">
                {displayedText}
                <span className="inline-block w-0.5 h-5 ml-1 align-middle bg-indigo-600 animate-pulse" />
              </div>
            ) : (
              <div data-testid="osk-input-preview" className="text-lg text-zinc-400">
                {ssh ? "Select keys below" : placeholder}
              </div>
            )}
          </div>
          <span className="text-xs text-zinc-400 font-medium">{value.length}</span>
        </div>

        {/* Control Row */}
        <div className="grid grid-cols-8 gap-2 mb-2.5">
          {(["QWERTY", "NUMERIC", "SYMBOLS"] as KeyboardLayoutMode[]).map((mode, idx) => (
            <button
              key={mode}
              type="button"
              data-focus-id={`osk-mode-${mode.toLowerCase()}`}
              data-focus-scope="osk"
              data-focus-row={0}
              data-focus-col={idx}
              onClick={() => setLayout(mode)}
              className={`py-2 rounded-xl text-xs font-semibold tv-spring ${
                layout === mode
                  ? "bg-zinc-950 text-white"
                  : "bg-zinc-100 text-zinc-700 border border-zinc-200/70"
              }`}
            >
              {mode === "QWERTY" ? "ABC" : mode === "NUMERIC" ? "123" : "#+="}
            </button>
          ))}

          <button
            type="button"
            data-focus-id="osk-key-shift"
            data-focus-scope="osk"
            data-focus-row={0}
            data-focus-col={3}
            onClick={() => setShift((s) => !s)}
            className={`py-2 rounded-xl text-xs font-semibold tv-spring ${
              shift ? "bg-indigo-600 text-white" : "bg-zinc-100 text-zinc-700 border border-zinc-200/70"
            }`}
          >
            Shift
          </button>

          <button
            type="button"
            data-focus-id="osk-key-capslock"
            data-focus-scope="osk"
            data-focus-row={0}
            data-focus-col={4}
            onClick={() => setCapsLock((c) => !c)}
            className={`py-2 rounded-xl text-xs font-semibold tv-spring ${
              capsLock ? "bg-indigo-600 text-white" : "bg-zinc-100 text-zinc-700 border border-zinc-200/70"
            }`}
          >
            Caps
          </button>

          <button
            type="button"
            data-focus-id="osk-key-pw-toggle"
            data-focus-scope="osk"
            data-focus-row={0}
            data-focus-col={5}
            onClick={() => setShowPassword((p) => !p)}
            className="py-2 rounded-xl text-xs font-semibold bg-zinc-100 text-zinc-700 border border-zinc-200/70 flex items-center justify-center gap-1 tv-spring"
          >
            {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{showPassword ? "Hide" : "Show"}</span>
          </button>

          <button
            type="button"
            data-focus-id="osk-key-backspace"
            data-focus-scope="osk"
            data-focus-row={0}
            data-focus-col={6}
            onClick={() => updateText(value.slice(0, -1))}
            className="py-2 rounded-xl text-xs font-semibold bg-zinc-100 text-zinc-800 border border-zinc-200/70 flex items-center justify-center gap-1 tv-spring"
          >
            <Delete className="w-3.5 h-3.5" />
            <span>Del</span>
          </button>

          <button
            type="button"
            data-focus-id="osk-key-clear"
            data-focus-scope="osk"
            data-focus-row={0}
            data-focus-col={7}
            onClick={() => updateText("")}
            className="py-2 rounded-xl text-xs font-semibold bg-zinc-100 text-rose-600 border border-zinc-200/70 tv-spring"
          >
            Clear
          </button>
        </div>

        {/* Character Matrix */}
        <div className="space-y-2 mb-3">
          {activeRows.map((rowChars, rIdx) => (
            <div
              key={`row-${layout}-${rIdx}`}
              className={`grid gap-1.5 ${rowChars.length === 12 ? "grid-cols-12" : "grid-cols-6"}`}
            >
              {rowChars.map((ch, cIdx) => {
                const displayChar =
                  ch.length === 1 && /[a-z]/i.test(ch)
                    ? shift || capsLock
                      ? ch.toUpperCase()
                      : ch.toLowerCase()
                    : ch;
                return (
                  <button
                    key={`key-${rIdx}-${cIdx}-${ch}`}
                    type="button"
                    data-focus-id={`osk-char-${rIdx}-${cIdx}`}
                    data-focus-scope="osk"
                    data-focus-row={rIdx + 1}
                    data-focus-col={cIdx}
                    onClick={() => handleCharKey(ch)}
                    className="h-11 rounded-xl bg-white text-zinc-900 font-semibold text-base border border-zinc-200/90 shadow-sm flex items-center justify-center tv-spring"
                  >
                    {displayChar}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {/* Bottom Action Bar */}
        <div className="grid grid-cols-12 gap-2">
          <button
            type="button"
            data-focus-id="osk-key-cancel"
            data-focus-scope="osk"
            data-focus-row={5}
            data-focus-col={0}
            onClick={onCancel}
            className="col-span-2 py-2.5 rounded-xl bg-zinc-100 text-zinc-700 font-semibold text-sm flex items-center justify-center gap-1.5 tv-spring"
          >
            <X className="w-4 h-4" />
            <span>Cancel</span>
          </button>

          <button
            type="button"
            data-focus-id="osk-key-space"
            data-focus-scope="osk"
            data-focus-row={5}
            data-focus-col={2}
            onClick={() => updateText(value + " ")}
            className="col-span-5 py-2.5 rounded-xl bg-white text-zinc-700 font-medium text-sm border border-zinc-200 tv-spring"
          >
            Space
          </button>

          {!ssh && fieldType !== "text" && (
          <button
            type="button"
            data-focus-id="osk-key-search"
            data-focus-scope="osk"
            data-focus-row={5}
            data-focus-col={7}
            onClick={() => onCommit(value, "search")}
            className="col-span-2 py-2.5 rounded-xl bg-indigo-600 text-white font-semibold text-sm flex items-center justify-center gap-1.5 tv-spring"
          >
            <Search className="w-4 h-4" />
            <span>Search</span>
          </button>)}

          <button
            type="button"
            data-focus-id="osk-key-done"
            data-focus-scope="osk"
            data-focus-row={5}
            data-focus-col={9}
            onClick={() => onCommit(value, "done")}
            className="col-span-3 py-2.5 rounded-xl bg-zinc-950 text-white font-semibold text-sm flex items-center justify-center gap-1.5 tv-spring"
          >
            <Check className="w-4 h-4" />
            <span>{ssh ? (label.startsWith("Confirm") ? "Save" : "Next") : "Done"}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
