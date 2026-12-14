import { createRoot } from 'react-dom/client';
import './webBridge'; // before App: it reads window.lookinglass
import './index.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(<App />);
