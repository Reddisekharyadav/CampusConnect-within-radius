import { useEffect, useRef, useState, type FormEvent } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Layers,
  Loader2,
  MapPin,
  Search,
  X,
} from "lucide-react";
import type { CampusMediaItem, Coordinates, NearbyUser } from "../types";

interface NominatimResult {
  place_id: number;
  display_name: string;
  name?: string;
  type?: string;
  lat: string;
  lon: string;
}

type MapStyle = "osm" | "satellite" | "terrain";

const TILE_LAYERS: Record<
  MapStyle,
  { label: string; url: string; attribution: string; maxZoom: number }
> = {
  osm: {
    label: "Streets",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 19,
  },
  satellite: {
    label: "Satellite",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri",
    maxZoom: 19,
  },
  terrain: {
    label: "Terrain",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri &mdash; Esri, USGS, NOAA",
    maxZoom: 19,
  },
};

interface CampusMapProps {
  coords: Coordinates;
  radius: number;
  nearbyUsers: NearbyUser[];
  mediaItems: CampusMediaItem[];
  isDemoMode: boolean;
  onMoveDemoCoords?: (next: Coordinates) => void;
  onOpenChatWithUser: (user: NearbyUser) => void;
  onOpenMediaItem?: (item: CampusMediaItem) => void;
}

export function CampusMap({
  coords,
  radius,
  nearbyUsers,
  mediaItems,
  isDemoMode,
  onMoveDemoCoords,
  onOpenChatWithUser,
  onOpenMediaItem,
}: Readonly<CampusMapProps>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayersRef = useRef<Record<MapStyle, L.TileLayer> | null>(null);
  const selfMarkerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const searchMarkerRef = useRef<L.Marker | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const [mapStyle, setMapStyle] = useState<MapStyle>("osm");
  const [legendOpen, setLegendOpen] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<NominatimResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [hasSearchPin, setHasSearchPin] = useState(false);

  // Keep latest callbacks in refs so map click handlers never go stale
  const onMoveRef = useRef(onMoveDemoCoords);
  const isDemoRef = useRef(isDemoMode);
  const onChatRef = useRef(onOpenChatWithUser);
  const onMediaRef = useRef(onOpenMediaItem);
  onMoveRef.current = onMoveDemoCoords;
  isDemoRef.current = isDemoMode;
  onChatRef.current = onOpenChatWithUser;
  onMediaRef.current = onOpenMediaItem;

  // Initialize Leaflet map once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [coords.latitude, coords.longitude],
      zoom: 17,
      zoomControl: false,
      attributionControl: true,
    });

    L.control.zoom({ position: "bottomright" }).addTo(map);

    const layers: Record<MapStyle, L.TileLayer> = {
      osm: L.tileLayer(TILE_LAYERS.osm.url, {
        attribution: TILE_LAYERS.osm.attribution,
        maxZoom: TILE_LAYERS.osm.maxZoom,
      }),
      satellite: L.tileLayer(TILE_LAYERS.satellite.url, {
        attribution: TILE_LAYERS.satellite.attribution,
        maxZoom: TILE_LAYERS.satellite.maxZoom,
      }),
      terrain: L.tileLayer(TILE_LAYERS.terrain.url, {
        attribution: TILE_LAYERS.terrain.attribution,
        maxZoom: TILE_LAYERS.terrain.maxZoom,
      }),
    };

    layers.osm.addTo(map);
    baseLayersRef.current = layers;

    L.control
      .layers(
        {
          [TILE_LAYERS.osm.label]: layers.osm,
          [TILE_LAYERS.satellite.label]: layers.satellite,
          [TILE_LAYERS.terrain.label]: layers.terrain,
        },
        undefined,
        { position: "topright" }
      )
      .addTo(map);

    map.on("baselayerchange", (event: L.LayersControlEvent) => {
      const matched = (Object.keys(TILE_LAYERS) as MapStyle[]).find(
        (key) => TILE_LAYERS[key].label === event.name
      );
      if (matched) {
        setMapStyle(matched);
      }
    });

    const selfIcon = L.divIcon({
      className: "cr-map-self-pin",
      html: `<div class="cr-self-ring"><div class="cr-self-core"></div></div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });

    selfMarkerRef.current = L.marker([coords.latitude, coords.longitude], {
      icon: selfIcon,
      zIndexOffset: 500,
    }).addTo(map);

    circleRef.current = L.circle([coords.latitude, coords.longitude], {
      radius,
      color: "#2563eb",
      weight: 2,
      opacity: 0.75,
      fillColor: "#3b82f6",
      fillOpacity: 0.12,
    }).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);

    map.on("click", (e: L.LeafletMouseEvent) => {
      if (isDemoRef.current && onMoveRef.current) {
        onMoveRef.current({
          latitude: Number(e.latlng.lat.toFixed(6)),
          longitude: Number(e.latlng.lng.toFixed(6)),
        });
      }
    });

    mapRef.current = map;

    // Ensure accurate sizing once container layout settles
    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 150);

    return () => {
      window.clearTimeout(resizeTimer);
      searchAbortRef.current?.abort();
      searchMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
      baseLayersRef.current = null;
      selfMarkerRef.current = null;
      circleRef.current = null;
      markersLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap active tile layer when toolbar style changes (stays synced with L.control.layers)
  useEffect(() => {
    const map = mapRef.current;
    const layers = baseLayersRef.current;
    if (!map || !layers) return;

    (Object.keys(layers) as MapStyle[]).forEach((key) => {
      const layer = layers[key];
      if (key === mapStyle) {
        if (!map.hasLayer(layer)) {
          layer.addTo(map);
        }
      } else if (map.hasLayer(layer)) {
        map.removeLayer(layer);
      }
    });
  }, [mapStyle]);

  // Update center marker and radius circle smoothly
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selfMarkerRef.current || !circleRef.current) return;
    const latLng: [number, number] = [coords.latitude, coords.longitude];
    selfMarkerRef.current.setLatLng(latLng);
    circleRef.current.setLatLng(latLng);
    circleRef.current.setRadius(radius);
  }, [coords.latitude, coords.longitude, radius]);

  // Render nearby user pins and media drop pins using safe DOM nodes
  useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const user of nearbyUsers) {
      if (typeof user.latitude !== "number" || typeof user.longitude !== "number") continue;

      const labelText = (user.fullName || user.username).slice(0, 2).toUpperCase();
      const pinEl = document.createElement("div");
      pinEl.className = user.isAnonymous ? "cr-user-pin cr-user-pin-anon" : "cr-user-pin";
      pinEl.textContent = user.isAnonymous ? "?" : labelText;

      const icon = L.divIcon({
        className: "cr-map-div-icon",
        html: pinEl,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      });

      const popupRoot = document.createElement("div");
      popupRoot.className = "cr-map-popup";

      const title = document.createElement("strong");
      title.textContent = user.isAnonymous ? user.username : user.fullName || user.username;
      popupRoot.appendChild(title);

      const meta = document.createElement("div");
      meta.className = "cr-map-popup-meta";
      const genderLabel =
        user.gender === "male"
          ? "♂ Male"
          : user.gender === "female"
          ? "♀ Female"
          : "";
      meta.textContent = [
        `${user.distance}m away`,
        genderLabel,
        user.isAnonymous ? "Anonymous" : user.vibe || "",
      ]
        .filter(Boolean)
        .join(" · ");
      popupRoot.appendChild(meta);

      if (!user.isAnonymous && user.bio) {
        const bioEl = document.createElement("p");
        bioEl.className = "cr-map-popup-bio";
        bioEl.textContent = user.bio;
        popupRoot.appendChild(bioEl);
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cr-map-popup-btn";
      btn.textContent = "Chat anonymously";
      btn.addEventListener("click", () => {
        onChatRef.current(user);
      });
      popupRoot.appendChild(btn);

      L.marker([user.latitude, user.longitude], { icon })
        .bindPopup(popupRoot, { maxWidth: 230 })
        .addTo(layer);
    }

    for (const item of mediaItems.slice(0, 12)) {
      if (typeof item.latitude !== "number" || typeof item.longitude !== "number") continue;

      const pinEl = document.createElement("div");
      pinEl.className =
        item.kind === "reel" ? "cr-media-pin cr-media-pin-reel" : "cr-media-pin";
      pinEl.textContent = item.kind === "reel" ? "▶" : "◎";

      const icon = L.divIcon({
        className: "cr-map-div-icon",
        html: pinEl,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });

      const popupRoot = document.createElement("div");
      popupRoot.className = "cr-map-popup";

      const title = document.createElement("strong");
      title.textContent = `${item.kind === "reel" ? "Campus Reel" : "Photo"} · ${item.spotLabel}`;
      popupRoot.appendChild(title);

      const meta = document.createElement("div");
      meta.className = "cr-map-popup-meta";
      meta.textContent = `${item.author}${item.distance !== undefined ? ` · ${item.distance}m` : ""}`;
      popupRoot.appendChild(meta);

      if (item.caption) {
        const cap = document.createElement("p");
        cap.className = "cr-map-popup-bio";
        cap.textContent = item.caption.slice(0, 90);
        popupRoot.appendChild(cap);
      }

      if (onMediaRef.current) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cr-map-popup-btn";
        btn.textContent = item.kind === "reel" ? "Watch reel" : "Open photo";
        btn.addEventListener("click", () => {
          onMediaRef.current?.(item);
        });
        popupRoot.appendChild(btn);
      }

      L.marker([item.latitude, item.longitude], { icon })
        .bindPopup(popupRoot, { maxWidth: 230 })
        .addTo(layer);
    }
  }, [nearbyUsers, mediaItems]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    map.setView([coords.latitude, coords.longitude], radius <= 120 ? 17 : radius <= 300 ? 16 : 15, {
      animate: true,
    });
  };

  const clearSearch = () => {
    searchAbortRef.current?.abort();
    setSearchQuery("");
    setSearchResults([]);
    setSearchError("");
    setSearchOpen(false);
    setSearchLoading(false);
    if (searchMarkerRef.current && mapRef.current) {
      mapRef.current.removeLayer(searchMarkerRef.current);
      searchMarkerRef.current = null;
    }
    setHasSearchPin(false);
  };

  const handleSelectSearchResult = (result: NominatimResult) => {
    const lat = Number.parseFloat(result.lat);
    const lon = Number.parseFloat(result.lon);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    ) {
      setSearchError("Invalid coordinates returned for this place.");
      return;
    }

    const map = mapRef.current;
    if (!map) return;

    const primaryName =
      result.name?.trim() || result.display_name.split(",")[0]?.trim() || "Campus location";
    setSearchQuery(primaryName);
    setSearchOpen(false);
    setSearchError("");

    if (searchMarkerRef.current) {
      map.removeLayer(searchMarkerRef.current);
      searchMarkerRef.current = null;
    }

    const pinEl = document.createElement("div");
    pinEl.className = "cr-search-pin";
    pinEl.textContent = "★";

    const icon = L.divIcon({
      className: "cr-map-div-icon",
      html: pinEl,
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    });

    const popupRoot = document.createElement("div");
    popupRoot.className = "cr-map-popup";

    const title = document.createElement("strong");
    title.textContent = primaryName;
    popupRoot.appendChild(title);

    const subtitle = document.createElement("p");
    subtitle.className = "cr-map-popup-bio";
    subtitle.textContent = result.display_name;
    popupRoot.appendChild(subtitle);

    const coordsMeta = document.createElement("div");
    coordsMeta.className = "cr-map-popup-meta";
    coordsMeta.textContent = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    popupRoot.appendChild(coordsMeta);

    if (isDemoRef.current && onMoveRef.current) {
      const moveBtn = document.createElement("button");
      moveBtn.type = "button";
      moveBtn.className = "cr-map-popup-btn";
      moveBtn.textContent = "Move demo pin here";
      moveBtn.addEventListener("click", () => {
        onMoveRef.current?.({
          latitude: Number(lat.toFixed(6)),
          longitude: Number(lon.toFixed(6)),
        });
        map.closePopup();
      });
      popupRoot.appendChild(moveBtn);
    }

    const marker = L.marker([lat, lon], { icon, zIndexOffset: 600 })
      .bindPopup(popupRoot, { maxWidth: 250 })
      .addTo(map);
    searchMarkerRef.current = marker;
    setHasSearchPin(true);

    map.flyTo([lat, lon], 17, { duration: 0.9 });
    marker.openPopup();
  };

  const handleSearchSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearchError("");
      setSearchOpen(false);
      return;
    }

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setSearchLoading(true);
    setSearchError("");
    setSearchOpen(true);

    try {
      const delta = 0.08;
      const viewbox = [
        (coords.longitude - delta).toFixed(5),
        (coords.latitude + delta).toFixed(5),
        (coords.longitude + delta).toFixed(5),
        (coords.latitude - delta).toFixed(5),
      ].join(",");

      const url =
        `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1` +
        `&viewbox=${encodeURIComponent(viewbox)}&q=${encodeURIComponent(trimmed)}`;

      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: "application/json",
        },
      });

      if (!res.ok) {
        throw new Error(`Search service returned ${res.status}`);
      }

      const data: unknown = await res.json();
      const parsed: NominatimResult[] = Array.isArray(data)
        ? data.filter(
            (item): item is NominatimResult =>
              Boolean(item) &&
              typeof item === "object" &&
              typeof (item as NominatimResult).display_name === "string" &&
              typeof (item as NominatimResult).lat === "string" &&
              typeof (item as NominatimResult).lon === "string"
          )
        : [];

      setSearchResults(parsed);
      if (parsed.length === 0) {
        setSearchError("No matching campus or map locations found.");
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setSearchResults([]);
      setSearchError("Could not reach OpenStreetMap search. Try again in a moment.");
    } finally {
      if (searchAbortRef.current === controller) {
        setSearchLoading(false);
      }
    }
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white">
      {/* Top map controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5 bg-white">
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <MapPin size={14} className="text-blue-600 shrink-0" aria-hidden="true" />
          <span className="font-mono tabular-nums text-slate-800">
            {coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)}
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span>{radius}m radius</span>
        </div>

        <div className="flex items-center gap-2">
          <div
            className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5"
            role="group"
            aria-label="Map style"
          >
            {(Object.keys(TILE_LAYERS) as MapStyle[]).map((styleKey) => (
              <button
                key={styleKey}
                type="button"
                onClick={() => setMapStyle(styleKey)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mapStyle === styleKey
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {TILE_LAYERS[styleKey].label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleRecenter}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
            title="Recenter on your location"
          >
            <Crosshair size={14} aria-hidden="true" />
            <span className="hidden sm:inline">Recenter</span>
          </button>
        </div>
      </div>

      {/* Interactive Leaflet canvas + floating search bar + floating pin legend */}
      <div className="relative">
        <div
          ref={containerRef}
          className="w-full h-[340px] lg:h-[520px] z-0"
          aria-label="Interactive nearby campus map"
        />

        {/* Floating Nominatim OpenStreetMap location search */}
        <div
          className="absolute top-3 left-3 right-16 sm:right-auto sm:w-80 z-[400]"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
        >
          <form
            onSubmit={handleSearchSubmit}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-md px-2.5 py-1.5 shadow-md focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20"
            role="search"
            aria-label="Search campus locations"
          >
            <Search size={14} className="text-slate-400 shrink-0" aria-hidden="true" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (!e.target.value.trim()) {
                  setSearchResults([]);
                  setSearchError("");
                  setSearchOpen(false);
                }
              }}
              onFocus={() => {
                if (searchResults.length > 0 || searchError) {
                  setSearchOpen(true);
                }
              }}
              placeholder="Jump to campus spot or address..."
              aria-label="Search campus or map location"
              className="w-full min-w-0 bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            {searchQuery || hasSearchPin ? (
              <button
                type="button"
                onClick={clearSearch}
                aria-label="Clear location search"
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
              >
                <X size={13} aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="submit"
              disabled={searchLoading || !searchQuery.trim()}
              className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
            >
              {searchLoading ? (
                <Loader2 size={13} className="animate-spin" aria-hidden="true" />
              ) : (
                "Go"
              )}
            </button>
          </form>

          {searchOpen && (searchResults.length > 0 || searchError) ? (
            <div className="mt-1.5 overflow-hidden rounded-xl border border-slate-200/90 bg-white/98 backdrop-blur-md shadow-lg">
              {searchError ? (
                <p className="px-3 py-2.5 text-xs text-slate-600">{searchError}</p>
              ) : (
                <ul className="max-h-56 overflow-y-auto divide-y divide-slate-100" role="listbox">
                  {searchResults.map((result) => {
                    const parts = result.display_name.split(",");
                    const primary = result.name?.trim() || parts[0]?.trim() || result.display_name;
                    const secondary = parts.slice(1).join(",").trim();
                    return (
                      <li key={result.place_id}>
                        <button
                          type="button"
                          onClick={() => handleSelectSearchResult(result)}
                          className="w-full flex items-start gap-2 px-3 py-2 text-left hover:bg-blue-50/70 transition-colors cursor-pointer"
                        >
                          <MapPin
                            size={13}
                            className="text-emerald-600 mt-0.5 shrink-0"
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 truncate">
                              {primary}
                            </div>
                            {secondary ? (
                              <div className="text-[11px] text-slate-500 truncate">
                                {secondary}
                              </div>
                            ) : null}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : null}
        </div>

        <aside
          aria-label="Map pin legend"
          className="absolute bottom-3 left-3 z-[400] max-w-[210px] rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-md shadow-md text-xs text-slate-700"
        >
          <button
            type="button"
            onClick={() => setLegendOpen((open) => !open)}
            aria-expanded={legendOpen}
            className="w-full flex items-center justify-between gap-3 px-3 py-2 font-semibold text-slate-900 cursor-pointer"
          >
            <span className="whitespace-nowrap">Map Legend</span>
            {legendOpen ? (
              <ChevronDown size={14} className="text-slate-500 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronUp size={14} className="text-slate-500 shrink-0" aria-hidden="true" />
            )}
          </button>

          {legendOpen ? (
            <ul className="border-t border-slate-100 px-3 py-2 space-y-1.5">
              <li className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="w-4 h-4 rounded-full bg-blue-600/20 flex items-center justify-center shrink-0"
                >
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-600 border border-white" />
                </span>
                <span className="text-slate-700">Your location</span>
              </li>
              <li className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="w-4 h-4 rounded-[5px] bg-white border-2 border-blue-600 shrink-0"
                />
                <span className="text-slate-700">Nearby users</span>
              </li>
              <li className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="w-4 h-4 rounded-[5px] bg-slate-900 text-white text-[9px] font-bold flex items-center justify-center shrink-0"
                >
                  ?
                </span>
                <span className="text-slate-700">Anonymous users</span>
              </li>
              <li className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="w-4 h-4 rounded-full bg-white border-2 border-amber-500 text-slate-900 text-[9px] font-bold flex items-center justify-center shrink-0"
                >
                  ◎
                </span>
                <span className="text-slate-700">Campus photos</span>
              </li>
              <li className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="w-4 h-4 rounded-full bg-amber-500 text-white text-[8px] font-bold flex items-center justify-center shrink-0"
                >
                  ▶
                </span>
                <span className="text-slate-700">Campus reels</span>
              </li>
              <li className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="w-4 h-4 rounded-full bg-emerald-500 text-white text-[9px] font-bold flex items-center justify-center shrink-0"
                >
                  ★
                </span>
                <span className="text-slate-700">Searched location</span>
              </li>
            </ul>
          ) : null}
        </aside>
      </div>

      {/* Compact legend footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-4 py-2 text-xs text-slate-500">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <Layers size={13} className="text-slate-400" aria-hidden="true" />
            Free OpenStreetMap / Esri live map
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {nearbyUsers.length} nearby · {mediaItems.length} campus drops
          </span>
        </div>
        {isDemoMode ? (
          <span className="text-blue-700 font-medium">
            Tap anywhere on the map to move your demo pin
          </span>
        ) : null}
      </div>
    </div>
  );
}
