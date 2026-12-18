import { useEffect, useState } from "react";
import { localDay, msToMidnight } from "../lib/planner";

/** Today's local date (`YYYY-MM-DD`). Changes at midnight, and when the tab is shown again on a later day. */
export function useToday(): string {
  const [day, setDay] = useState(localDay);
  useEffect(() => {
    const check = () => setDay(localDay());
    const timer = setTimeout(check, msToMidnight() + 1000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [day]);
  return day;
}
