import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useTheme } from '../theme.jsx';
import { basemapStyle, applyBasemap, addTerritoryLayers, territoriesToGeoJSON } from '../mapConfig';
import Icon from './Icon.jsx';

function setTerritories(map, data) {
  map.getSource('territories').setData(data);
  const bounds = new maplibregl.LngLatBounds();
  for (const feature of data.features) {
    for (const point of feature.geometry.coordinates[0]) bounds.extend(point);
  }
  if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 38, maxZoom: 16, duration: 0 });
}

function PreviewMap({ data }) {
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
      map.on('load', load);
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
      map?.off('load', load);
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
      {status === 'ready' && <span className="territory-preview-label"><span /> Your territory</span>}
    </div>
  );
}

export default function TerritoryPreview({ territories, userId }) {
  const data = useMemo(() => territoriesToGeoJSON(
    territories.filter((territory) => Array.isArray(territory.boundary) && territory.boundary.length >= 4 && territory.boundary.every(
      (point) => Array.isArray(point) && point.length >= 2 &&
        Number.isFinite(point[0]) && Math.abs(point[0]) <= 180 &&
        Number.isFinite(point[1]) && Math.abs(point[1]) <= 90,
    )), userId,
  ), [territories, userId]);

  if (!data.features.length) {
    return (
      <div className="territory-preview-empty">
        <span className="territory-preview-empty-icon"><Icon name="map" size={32} /></span>
        <h3>{territories.length ? 'Your ground, at a glance' : 'There is ground to discover'}</h3>
        <p>{territories.length
          ? 'These bases do not have a saved map boundary. You can still see their details in My Bases.'
          : 'Head out on a walk to start making this map your own. Open routes can claim territory too.'}</p>
      </div>
    );
  }
  return <>
    <PreviewMap data={data} />
    {data.features.length < territories.length &&
      <p className="territory-preview-boundary-note">Some saved bases do not have a usable map boundary. Their area is still included below.</p>}
  </>;
}
