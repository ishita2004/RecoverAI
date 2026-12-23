import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css'; // first, so that each component's own styles can add to it
import { App } from './App';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
