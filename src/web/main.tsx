import { render } from 'preact';
import { App } from './App.tsx';
import { language } from './i18n.ts';
import './styles.css';

document.documentElement.lang = language;
const root = document.getElementById('app');
if (root) render(<App />, root);

// Browsers only offer this over HTTPS and on localhost.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch((error: unknown) => console.error(error));
}
