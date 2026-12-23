// Leaflet, the map library the map on Transactions uses, built as its own file (assets/js/leaflet.js and leaflet.css) and
// loaded only when the map is first shown, so app.js stays small. See loadLeaflet in features/map.ts.
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';

(window as unknown as { L: typeof L }).L = L;
