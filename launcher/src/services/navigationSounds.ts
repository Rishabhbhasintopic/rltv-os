// One audio graph per launcher. Short attack and release ramps avoid pops.
export const SOUNDS_KEY = "rltv_navigation_sounds";
export function soundsEnabled() {
  try { return localStorage.getItem(SOUNDS_KEY) !== "off"; }
  catch { return true; }
}

let context: AudioContext | undefined;
export function playCue(kind: "move" | "click") {
  if (typeof window.AudioContext !== "function") return;
  try {
    if (!context || context.state === "closed") {
      context = new AudioContext({ latencyHint: "interactive" });
    }
    const ctx = context;
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    const t = ctx.currentTime;
    const click = kind === "click";
    const end = t + (click ? 0.085 : 0.046);
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.frequency.setValueAtTime(click ? 660 : 880, t);
    oscillator.frequency.exponentialRampToValueAtTime(click ? 990 : 740, end);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(click ? 0.085 : 0.055, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    oscillator.start(t);
    oscillator.stop(end);
  } catch {
    // Navigation must remain usable if the output device is unavailable.
  }
}
