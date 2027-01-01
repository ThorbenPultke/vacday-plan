import { render } from 'preact';
import { App } from './App.tsx';
import { language } from './i18n.ts';
import './styles.css';

document.documentElement.lang = language;
const root = document.getElementById('app');
if (root) render(<App />, root);
