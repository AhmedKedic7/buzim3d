'use client';

import dynamic from 'next/dynamic';

// Three.js needs the browser (WebGL, window), so the map is rendered client-side only.
const BuzimMap = dynamic(() => import('./BuzimMap'), {
  ssr: false,
  loading: () => <div className="loading">Učitavam Bužim…</div>,
});

export default function MapLoader() {
  return <BuzimMap />;
}
