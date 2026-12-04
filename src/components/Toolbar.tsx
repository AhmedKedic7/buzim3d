interface Props {
  traffic: boolean;
  night: boolean;
  following: boolean;
  onTraffic(): void;
  onNight(): void;
  onFollow(): void;
  onHome(): void;
}

export default function Toolbar({ traffic, night, following, onTraffic, onNight, onFollow, onHome }: Props) {
  return (
    <div className="tools">
      <button className="card" aria-pressed={traffic} onClick={onTraffic} title="Saobraćaj">🚗 Saobraćaj</button>
      <button className="card" aria-pressed={following} onClick={onFollow} title="Prati auto">
        🎥 {following ? 'Drugo auto' : 'Prati auto'}
      </button>
      <button className="card" aria-pressed={night} onClick={onNight} title="Dan / noć">{night ? '☀️ Dan' : '🌙 Noć'}</button>
      <button className="card" onClick={onHome} title="Početni pogled" aria-label="Početni pogled">⌂</button>
    </div>
  );
}
