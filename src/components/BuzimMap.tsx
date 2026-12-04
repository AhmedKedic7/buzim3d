'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ATTRACTIONS } from '@/data/attractions';
import { MapEngine } from '@/lib/map/engine';
import { Terrain } from '@/lib/map/terrain';
import type { Landmark, MapData } from '@/lib/map/types';
import InfoPanel from './InfoPanel';
import Sidebar from './Sidebar';
import Toolbar from './Toolbar';

export default function BuzimMap() {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<MapEngine | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [landmarks, setLandmarks] = useState<Landmark[]>([]);
  const [selected, setSelected] = useState<Landmark | null>(null);
  const [night, setNight] = useState(false);
  const [traffic, setTraffic] = useState(true);
  const [following, setFollowing] = useState(false);

  const select = useCallback((l: Landmark | null, fly = false) => {
    setSelected(l);
    if (l && fly) engine.current?.focus(l);
  }, []);

  // create the 3D engine once
  useEffect(() => {
    let disposed = false;
    const params = new URLSearchParams(window.location.search);
    Promise.all([fetch('/data/buzim.json').then(r => r.json() as Promise<MapData>), Terrain.load('/data')])
      .then(([data, terrain]) => {
        if (disposed || !host.current) return;
        const e = new MapEngine(host.current, data, terrain, ATTRACTIONS, {
          onSelect: l => setSelected(l),
          onFollowChange: setFollowing,
        }, { snap: params.has('snap') });
        engine.current = e;
        setLandmarks(e.landmarks);
        setStatus('ready');
        console.log(`Bužim 3D: ${e.stats.roadSegments} road segments, ${e.stats.vehicles} vehicles`);

        // deep link: /#fiskija or /#stari-grad-buzim
        const want = decodeURIComponent(window.location.hash.slice(1)).toLowerCase();
        const l = want && (e.landmarks.find(x => x.id === want) ?? e.landmarks.find(x => x.name.toLowerCase().includes(want)));
        if (l) { setSelected(l); e.focus(l); }
        if (params.has('follow')) e.followRandomCar();
        if (params.has('night')) setNight(true);
      })
      .catch(err => { console.error(err); if (!disposed) setStatus('error'); });
    return () => {
      disposed = true;
      engine.current?.dispose();
      engine.current = null;
    };
  }, []);

  useEffect(() => {
    engine.current?.setSelected(selected);
    if (status !== 'ready') return;
    const hash = selected?.listed ? `#${selected.id}` : '';
    if (window.location.hash !== hash) history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`);
  }, [selected, status]);
  useEffect(() => { engine.current?.setNight(night); }, [night, status]);
  useEffect(() => { engine.current?.setTraffic(traffic); }, [traffic, status]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSelected(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <main className="map-root">
      <div ref={host} className="map-canvas" />
      {status === 'loading' && <div className="loading">Učitavam Bužim…</div>}
      {status === 'error' && <div className="loading">Mapa se nije mogla učitati.</div>}

      <Sidebar landmarks={landmarks} onPick={l => select(l, true)} />
      <Toolbar
        traffic={traffic}
        night={night}
        following={following}
        onTraffic={() => setTraffic(t => !t)}
        onNight={() => setNight(n => !n)}
        onFollow={() => { setTraffic(true); engine.current?.followRandomCar(); }}
        onHome={() => { setSelected(null); engine.current?.flyHome(); }}
      />
      {selected && <InfoPanel landmark={selected} onClose={() => setSelected(null)} />}

      <div className="hint card">Lijevi klik + povuci: pomjeri · desni klik: rotiraj · točkić: zum</div>
      <div className="attrib">
        Autor: Ahmed Kedic · Podaci © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> · Wikipedia
      </div>
    </main>
  );
}
