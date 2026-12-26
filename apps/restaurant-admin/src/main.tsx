import { createRoot } from 'react-dom/client';
import { Application } from '@dineflow/themes/phase1';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('Application root is missing');

createRoot(container).render(
  <Application
    surface="restaurant-admin"
    heading="Restaurant administration"
  />,
);
