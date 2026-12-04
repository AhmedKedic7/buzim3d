import type { Landmark } from '@/lib/map/types';

const ORDER: Record<string, number> = { attraction: 0, wiki: 1, town: 2 };

export default function Sidebar({ landmarks, onPick }: { landmarks: Landmark[]; onPick: (l: Landmark) => void }) {
  const featured = landmarks
    .filter(l => l.listed && (l.category === 'attraction' || l.wiki))
    .sort((a, b) => (ORDER[a.category] ?? 3) - (ORDER[b.category] ?? 3) || Number(b.buildingIndex != null) - Number(a.buildingIndex != null));
  const other = landmarks
    .filter(l => l.listed && !featured.includes(l))
    .sort((a, b) => a.name.localeCompare(b.name, 'bs'));

  return (
    <aside className="brand card">
      <h1>Bužim 3D</h1>
      <p>Klikni na označenu zgradu ili atrakciju.</p>
      <ul className="places">
        <Section title="Atrakcije" items={featured} onPick={onPick} />
        <Section title="Ostala mjesta" items={other} onPick={onPick} />
      </ul>
    </aside>
  );
}

function Section({ title, items, onPick }: { title: string; items: Landmark[]; onPick: (l: Landmark) => void }) {
  if (!items.length) return null;
  return (
    <>
      <li><h2>{title}</h2></li>
      {items.map(l => (
        <li key={l.id + l.pos.join()}>
          <button onClick={() => onPick(l)}>
            <span>{l.name}</span>
            {l.wiki && <span className="w" title="Ima Wikipedia članak">W</span>}
            <span className="k">{l.kind}</span>
          </button>
        </li>
      ))}
    </>
  );
}
