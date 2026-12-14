import { useEffect, useState } from "react";
const Q = "(hover: none) and (pointer: coarse)";
export default function useIsTouch(): boolean {
  const [t, setT] = useState(() => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(Q).matches : false));
  useEffect(() => { const mq = window.matchMedia(Q); const on = () => setT(mq.matches); mq.addEventListener("change", on); return () => mq.removeEventListener("change", on); }, []);
  return t;
}
