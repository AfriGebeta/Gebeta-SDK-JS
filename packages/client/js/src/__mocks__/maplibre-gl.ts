type Handler = (...args: unknown[]) => void;

export class Map {
  private handlers: Record<string, Handler[]> = {};

  constructor(public options: unknown) {}

  on(event: string, handler: Handler) {
    if (!this.handlers[event]) this.handlers[event] = [];
    this.handlers[event].push(handler);
  }

  once(event: string, handler: Handler) {
    this.on(event, handler);
  }

  off(event: string, handler: Handler) {
    if (this.handlers[event]) {
      this.handlers[event] = this.handlers[event].filter(h => h !== handler);
    }
  }

  getContainer() {
    return document.createElement('div');
  }

  getBounds() {
    return {
      getWest: () => 0,
      getSouth: () => 0,
      getEast: () => 1,
      getNorth: () => 1,
    };
  }

  getZoom() {
    return 10;
  }

  getCenter() {
    return { lng: 0, lat: 0 };
  }

  getPixelRatio() {
    return 2;
  }

  setPixelRatio(_pixelRatio: number) {}

  getPitch() {
    return 0;
  }

  getBearing() {
    return 0;
  }

  getPadding() {
    return { top: 0, bottom: 0, left: 0, right: 0 };
  }

  setPadding(_padding: unknown) {}

  private readonly canvasContainer = document.createElement('div');
  getCanvasContainer() {
    return this.canvasContainer;
  }

  jumpTo(_options: unknown) {}

  getLayer(_id: string): unknown {
    return undefined;
  }

  moveLayer(_id: string, _beforeId?: string) {}

  getLayoutProperty(_layer: string, _name: string): unknown {
    return undefined;
  }

  easeTo(_options: unknown) {
    //mock impl.
  }

  resize() {}

  getStyle() {
    return { layers: [] };
  }

  setStyle(_style: unknown, _options?: unknown) {}

  hasImage(_id: string) {
    return false;
  }
  addImage(_id: string, _image: unknown, _options?: unknown) {}

  isStyleLoaded() {
    return true;
  }

  addSource(_id: string, _spec: unknown) {}
  getSource(_id: string) {
    return null;
  }
  removeSource(_id: string) {}

  addLayer(_spec: unknown, _beforeId?: string) {}
  removeLayer(_id: string) {}

  addControl(_control: unknown, _position?: string) {}

  fitBounds(_bounds: unknown, _options?: unknown) {}

  getPaintProperty(_layer: string, _name: string): unknown {
    return undefined;
  }

  isSourceLoaded(_id: string) {
    return true;
  }

  setPaintProperty(_layer: string, _name: string, _value: unknown) {}
  setLayoutProperty(_layer: string, _name: string, _value: unknown) {}
}

export class Marker {
  private lngLat: unknown;
  private _popup: unknown = null;
  private readonly element: HTMLElement;
  private readonly handlers: Record<string, Handler[]> = {};

  constructor(public options?: { element?: HTMLElement }) {
    this.element = options?.element ?? document.createElement('div');
  }

  getElement() {
    return this.element;
  }

  getPopup() {
    return this._popup;
  }

  on(event: string, handler: Handler) {
    (this.handlers[event] ??= []).push(handler);
    return this;
  }

  /** Test helper: fire a marker event (e.g. 'dragend'). */
  fire(event: string) {
    (this.handlers[event] ?? []).forEach(h => h());
  }

  setLngLat(lngLat: unknown) {
    this.lngLat = lngLat;
    return this;
  }

  setRotation(_degrees: number) {
    return this;
  }

  setOffset(_offset: unknown) {
    return this;
  }

  addTo(_map: unknown) {
    return this;
  }

  remove() {
    return;
  }

  getLngLat() {
    return this.lngLat;
  }

  setPopup(popup: unknown) {
    this._popup = popup;
    return this;
  }
}

export class Popup {
  content: { text?: string; html?: string; element?: unknown } = {};
  lngLat: unknown;

  constructor(public options?: Record<string, unknown>) {}

  setLngLat(lngLat: unknown) {
    this.lngLat = lngLat;
    return this;
  }

  setHTML(html: string) {
    this.content = { html };
    return this;
  }

  setText(text: string) {
    this.content = { text };
    return this;
  }

  setDOMContent(element: unknown) {
    this.content = { element };
    return this;
  }

  addTo(_map: unknown) {
    return this;
  }

  remove() {
    return;
  }
}

export class NavigationControl {}
export class GeolocateControl {}
export class FullscreenControl {}
export class ScaleControl {}
export class AttributionControl {}
export class TerrainControl {}

export class LngLat {
  constructor(
    public lng: number,
    public lat: number
  ) {}
}

export class MercatorCoordinate {}

export const getWorkerCount = () => 1;
export function setWorkerCount(_count: number) {}
export function addProtocol(_name: string, _handler: unknown) {}
export function removeProtocol(_name: string) {}

export class LngLatBounds {
  extendedPoints: [number, number][] = [];

  extend(lngLat: [number, number] | { lng: number; lat: number }) {
    const coords: [number, number] = Array.isArray(lngLat) ? lngLat : [lngLat.lng, lngLat.lat];
    this.extendedPoints.push(coords);
    return this;
  }
}

export default {
  Map,
  Marker,
  Popup,
  NavigationControl,
  GeolocateControl,
  FullscreenControl,
  ScaleControl,
  AttributionControl,
  TerrainControl,
  LngLat,
  MercatorCoordinate,
  LngLatBounds,
  getWorkerCount,
  setWorkerCount,
  addProtocol,
  removeProtocol,
};
