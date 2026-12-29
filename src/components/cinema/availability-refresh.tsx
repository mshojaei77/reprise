'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export function AvailabilityRefresh({ pending }: { pending: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!pending) return;
    let attempts = 0;
    const interval = window.setInterval(() => {
      attempts += 1;
      if (attempts > 20) {
        window.clearInterval(interval);
        return;
      }
      router.refresh();
    }, 6000);
    return () => window.clearInterval(interval);
  }, [pending, router]);
  return null;
}
