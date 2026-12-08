import { createRoot } from 'react-dom/client';
import { App } from './App.jsx';
import { LanguageProvider } from './i18n.jsx';
import './reference.css';
import './styles.css';
import './pack/studio.css';
import './mathsoul.css';

createRoot(document.getElementById('root')).render(<LanguageProvider><App /></LanguageProvider>);
