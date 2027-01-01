import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { useTheme } from '../theme.jsx';
import { basemapStyle, applyBasemap, addTerritoryLayers } from '../mapConfig';
import Icon from './Icon.jsx';

function setTerritories(map, data) {
  map.getSource('territories').setData(data);
  const bounds = new maplibregl.LngLatBounds();
  for (const feature of data.features) {
    for (const point of feature.geometry.coordinates[0]) bounds.extend(point);
  }
  if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 38, maxZoom: 16, duration: 0 });
}

export default function PreviewMap({ data }) {
  const { effective } = useTheme();
  const container = useRef(null);
  const mapRef = useRef(null);
  const readyRef = useRef(false);
  const latest = useRef({ data, theme: effective });
  latest.current = { data, theme: effective };
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    let map;
    let observer;
    let timer;
    setStatus('loading');
    setError('');
    readyRef.current = false;
    const fail = () => {
      window.clearTimeout(timer);
      setStatus('error');
      setError('The map could not finish loading. Check your connection and try again.');
    };
    const load = () => {
      window.clearTimeout(timer);
      try {
        addTerritoryLayers(map);
        applyBasemap(map, latest.current.theme);
        setTerritories(map, latest.current.data);
        readyRef.current = true;
        setStatus((previous) => previous === 'error' ? previous : 'ready');
      } catch {
        fail();
      }
    };
    const resize = () => map?.resize();
    try {
      const firstPoint = latest.current.data.features[0].geometry.coordinates[0][0];
      map = new maplibregl.Map({
        container: container.current,
        style: basemapStyle(latest.current.theme),
        center: firstPoint,
        zoom: 13,
        interactive: false,
        attributionControl: false,
      });
      mapRef.current = map;
      map.addControl(new maplibregl.AttributionControl({ compact: false }), 'bottom-right');
      map.getCanvas().setAttribute('tabindex', '-1');
      map.getCanvas().setAttribute('aria-label', 'Map of your owned territories');
      map.on('style.load', load); // not 'load', which also waits for every map tile
      map.on('error', fail);
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(resize);
        observer.observe(container.current);
      }
      window.addEventListener('resize', resize);
      timer = window.setTimeout(fail, 20_000);
    } catch {
      setStatus('error');
      setError('Map rendering is unavailable in this browser. Your territory details are still available below.');
    }
    return () => {
      window.clearTimeout(timer);
      observer?.disconnect();
      window.removeEventListener('resize', resize);
      map?.off('style.load', load);
      map?.off('error', fail);
      map?.remove();
      mapRef.current = null;
      readyRef.current = false;
    };
  }, [attempt]);

  useEffect(() => {
    if (!readyRef.current || !mapRef.current) return;
    try {
      applyBasemap(mapRef.current, effective);
      setTerritories(mapRef.current, data);
    } catch {
      setStatus('error');
      setError('The territory preview could not be updated. Please retry.');
    }
  }, [data, effective]);

  return (
    <div className="territory-preview">
      <div className="territory-preview-map" ref={container} />
      {status === 'loading' && <div className="territory-preview-loading" role="status">Finding your ground...</div>}
      {status === 'error' && <div className="territory-preview-error" role="alert">
        <Icon name="map" size={20} /><p>{error}</p>
        <button type="button" className="home-text-button" onClick={() => setAttempt((value) => value + 1)}>Retry map</button>
      </div>}
    </div>
  );
}
