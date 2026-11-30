import { useEffect, useState } from 'react';

const SUPPORTED_VIEWPORT_QUERY = '(min-width: 768px) and (min-height: 600px)';

export function useUnsupportedViewport() {
  const [unsupported, setUnsupported] = useState(
    () => typeof window !== 'undefined' && !window.matchMedia(SUPPORTED_VIEWPORT_QUERY).matches
  );

  useEffect(() => {
    const mql = window.matchMedia(SUPPORTED_VIEWPORT_QUERY);
    const handler = () => setUnsupported(!mql.matches);
    handler();
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  return unsupported;
}
