import * as React from "react";

const MOBILE_BREAKPOINT = 768;

// Compact navigation is not a phone capability gate: tablets retain editing.
export function useCompactLayout() {
  const [compact, setCompact] = React.useState(() => window.innerWidth < 1280);
  React.useEffect(() => {
    const query = window.matchMedia('(max-width: 1279px)');
    const update = () => setCompact(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return compact;
}

export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState<boolean | undefined>(undefined);

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
    const onChange = () => {
      setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    };
    mql.addEventListener("change", onChange);
    setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  return !!isMobile;
}
