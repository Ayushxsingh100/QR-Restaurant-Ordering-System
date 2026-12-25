import { createRoot } from 'react-dom/client';
import { FoundationSurface } from '@dineflow/themes';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('Application root is missing');

createRoot(container).render(
  <FoundationSurface
    surface="restaurant-admin"
    heading="Restaurant administration"
  />,
);
