import { useText } from './locale';

export function DisplayIdentifier() {
  const screen = new URLSearchParams(location.search);
  const t = useText(screen.get('lang') === 'ro' ? 'ro' : 'en');
  const role = screen.get('role');
  const title = role === 'audience' ? 'Audience' : role === 'stream' ? 'Online' : role === 'stage' ? 'Stage' : 'Unassigned';
  return <main className="display-identifier">
    <h1>{t(title)}</h1>
    <p dir="auto">{screen.get('name')}</p>
  </main>;
}
