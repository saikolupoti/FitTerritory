import { useMemo } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';
import { territoriesToGeoJSON } from '../mapConfig';
import { PreviewMap } from '../mapPages';
import Icon from './Icon.jsx';
import LoadGuard from './LoadGuard.jsx';

const waiting = <div className="territory-preview"><div className="territory-preview-map" /><div className="territory-preview-loading" role="status">Finding your ground...</div></div>;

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
    <LoadGuard className="territory-preview-empty territory-preview-failed"><PreviewMap data={data} waiting={waiting} /></LoadGuard>
    {data.features.length < territories.length &&
      <p className="territory-preview-boundary-note">Some saved bases do not have a usable map boundary. Their area is still included below.</p>}
  </>;
}
