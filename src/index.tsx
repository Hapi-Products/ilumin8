import { createRoot } from 'react-dom/client';
import { App } from './App';
import { SettingsWindow } from './SettingsWindow';
import { AudienceWindow } from './Stage';
import { StageMonitor } from './StageMonitor';
import { DisplayIdentifier } from './DisplayIdentifier';
import { onWindows } from './platform';
import './brand.css';
import './style.css';
import './windows.css';

const audience = location.hash === '#audience' || location.hash === '#stream';
const stage = location.hash === '#stage';
const settings = location.hash.startsWith('#settings/');
const identify = location.hash === '#identify-display';
if (audience || stage || identify) document.body.classList.add('audience-window');
if (onWindows && !audience && !stage && !identify) document.documentElement.dataset.platform = 'windows';
if (settings) document.body.classList.add(onWindows ? 'windows-settings-window' : 'mac-settings-window');
createRoot(document.querySelector('#root')!).render(identify ? <DisplayIdentifier /> : stage ? <StageMonitor /> : audience ? <AudienceWindow /> :
  settings ? <SettingsWindow initialPanel={location.hash.slice('#settings/'.length)} /> : <App />);
