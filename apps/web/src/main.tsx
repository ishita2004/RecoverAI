import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css'; // first, so that each component's own styles can add to it
import { App } from './App';
import { applyMovement } from './move';
import './motion.css'; // last, because it adds movement to the styles above

applyMovement();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
