import { useCallback, useEffect, useRef, useState } from "react";

export const SLEEP_TIMER_MINUTES = [15, 30, 60, 90, 120] as const;

/** A session-only timer. Selecting zero cancels it. */
export function useSleepTimer(onExpire: () => void) {
  const [deadline, setDeadline] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const expireRef = useRef(onExpire);
  useEffect(() => { expireRef.current = onExpire; }, [onExpire]);

  const selectMinutes = useCallback((minutes: number) => {
    if (minutes !== 0 && !SLEEP_TIMER_MINUTES.some((option) => option === minutes)) return;
    const current = Date.now();
    setNow(current);
    setDeadline(minutes === 0 ? null : current + minutes * 60_000);
  }, []);

  useEffect(() => {
    if (deadline === null) return;
    const check = () => {
      const current = Date.now();
      setNow(current);
      if (current >= deadline) {
        clearInterval(tick);
        clearTimeout(alarm);
        setDeadline(null);
        expireRef.current();
      }
    };
    const tick = setInterval(check, 1000);
    const alarm = setTimeout(check, Math.max(0, deadline - Date.now()));
    return () => {
      clearInterval(tick);
      clearTimeout(alarm);
    };
  }, [deadline]);

  return {
    selectMinutes,
    deadline,
    remainingSeconds: deadline === null ? 0 : Math.max(0, Math.ceil((deadline - now) / 1000))
  };
}
