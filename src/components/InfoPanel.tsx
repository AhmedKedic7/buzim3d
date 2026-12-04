'use client';

import { useEffect, useState } from 'react';
import type { Landmark, WikiSummary } from '@/lib/map/types';

const cache = new Map<string, Promise<WikiSummary | null>>();
function loadWiki(t: string) {
  if (!cache.has(t)) {
    cache.set(t, fetch(`/api/wiki?t=${encodeURIComponent(t)}`).then(r => (r.ok ? r.json() : null)).catch(() => null));
  }
  return cache.get(t)!;
}

const BUZIM_WIKI = 'https://bs.wikipedia.org/wiki/Bu%C5%BEim';

export default function InfoPanel({ landmark: l, onClose }: { landmark: Landmark; onClose: () => void }) {
  const [wiki, setWiki] = useState<WikiSummary | null | 'loading'>(l.wiki ? 'loading' : null);

  useEffect(() => {
    if (!l.wiki) { setWiki(null); return; }
    let live = true;
    setWiki('loading');
    loadWiki(l.wiki).then(w => { if (live) setWiki(w); });
    return () => { live = false; };
  }, [l.wiki]);

  const close = <button className="close" aria-label="Zatvori" onClick={onClose}>×</button>;

  if (l.wiki) {
    const [lang, ...rest] = l.wiki.split(':');
    const fallbackUrl = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(rest.join(':').replace(/ /g, '_'))}`;
    const w = wiki && wiki !== 'loading' ? wiki : null;
    return (
      <section className="info card">
        {close}
        {w?.image && <img src={w.image} alt="" />}
        <div className="body">
          <h3>{w?.title ?? l.name}</h3>
          <div className="kind">{w?.description ?? l.kind}</div>
          <p className={w ? 'extract' : 'extract muted'}>
            {wiki === 'loading' ? 'Učitavam sa Wikipedije…' : w?.extract ?? 'Sažetak se nije mogao učitati. Otvori članak direktno.'}
          </p>
          {l.description && <p className="muted">{l.description}</p>}
          <div className="actions">
            <a className="btn" target="_blank" rel="noopener noreferrer" href={w?.url ?? fallbackUrl}>Otvori na Wikipediji ↗</a>
            {w?.en && <a className="btn ghost" target="_blank" rel="noopener noreferrer" href={w.en}>English ↗</a>}
          </div>
        </div>
      </section>
    );
  }

  const plain = l.id.startsWith('way-');
  return (
    <section className="info card">
      {close}
      <div className="body">
        <h3>{l.name}</h3>
        {(l.kind || l.addr) && <div className="kind">{[l.kind, l.addr].filter(Boolean).join(' · ')}</div>}
        <p className={l.description ? 'extract' : 'muted'}>
          {l.description ?? (plain ? 'Obični objekat bez naziva u OpenStreetMap podacima.' : 'Ovaj objekat nema svoj Wikipedia članak.')}
        </p>
        <div className="actions">
          <a className="btn ghost" target="_blank" rel="noopener noreferrer" href={BUZIM_WIKI}>Bužim na Wikipediji</a>
          {l.links?.map(k => (
            <a key={k.url} className="btn ghost" target="_blank" rel="noopener noreferrer" href={k.url}>{k.label} ↗</a>
          ))}
          {l.osmUrl && <a className="btn ghost" target="_blank" rel="noopener noreferrer" href={l.osmUrl}>OpenStreetMap</a>}
        </div>
      </div>
    </section>
  );
}
