import { lastPlace, watchMe } from './location.js';
import { frameMe } from './mapConfig.js';

const SETTLED_METERS = 50;
const OLD_MS = 30_000;

// The map's "find my location" button. MapLibre's own button ignores the position the page
// already has and waits for a new GPS reading, which can take a long time indoors. This one
// goes to the known position at once and then corrects it. `follow` keeps the person centred
// until they drag the map. `instead` may handle the press itself by returning true.
export class LocateControl {
  constructor({ zoom = 15, follow = false, onFix = () => {}, onProblem = () => {}, instead = () => false } = {}) {
    Object.assign(this, { zoom, follow, onFix, onProblem, instead });
    this.end = null;
    this.stop = this.stop.bind(this);
    this.press = this.press.bind(this);
    this.dragged = (event) => { if (event.originalEvent) this.stop(); };
  }

  onAdd(map) {
    this.map = map;
    this.box = document.createElement('div');
    this.box.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    this.button = document.createElement('button');
    this.button.type = 'button';
    this.button.className = 'maplibregl-ctrl-geolocate';
    this.button.title = 'Find my location';
    this.button.setAttribute('aria-label', 'Find my location');
    this.button.innerHTML = '<span class="maplibregl-ctrl-icon" aria-hidden="true"></span>';
    this.button.addEventListener('click', this.press);
    this.box.append(this.button);
    map.on('dragstart', this.dragged);
    return this.box;
  }

  onRemove() {
    this.stop();
    this.map.off('dragstart', this.dragged);
    this.box.remove();
  }

  mark(name, on) { this.button.classList.toggle(`maplibregl-ctrl-geolocate-${name}`, on); }

  go(fix, options) { frameMe(this.map, fix, { zoom: Math.max(this.zoom, this.map.getZoom()), ...options }); }

  press() {
    if (this.instead()) return;
    const known = lastPlace();
    if (known) this.go(known);
    this.mark('active', true);
    this.mark('waiting', !known || Date.now() - known.time > OLD_MS);
    if (this.end) return; // already looking or following

    let framed = known;
    let first = true;
    this.end = watchMe((fix) => {
      this.onFix(fix);
      this.mark('waiting', false);
      const better = !framed || fix.accuracy <= framed.accuracy / 2;
      if (first || better) { framed = fix; this.go(fix); }
      else if (this.follow) this.map.easeTo({ center: [fix.lng, fix.lat] });
      first = false;
      if (!this.follow && fix.accuracy <= SETTLED_METERS) this.stop();
    }, (error) => {
      this.mark('waiting', false);
      if (!known || error.code === 1) { this.onProblem(error); this.stop(); }
    });
  }

  stop() {
    const end = this.end;
    this.end = null;
    end?.();
    if (this.button) { this.mark('waiting', false); this.mark('active', false); }
  }
}
