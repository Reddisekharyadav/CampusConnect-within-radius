import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  EyeOff,
  Film,
  Layers,
  Loader2,
  MapPin,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useTheme } from "../hooks/useTheme";
import {
  countHiddenMapFilters,
  DEFAULT_MAP_FILTERS,
  filterMapMediaItems,
  filterMapNearbyUsers,
  loadMapFilters,
  saveMapFilters,
  type MapEntityFilters,
} from "../utils/mapFilters";
import {
  computeDistanceMeters,
  computeRadiusBounds,
  formatMapDistance,
  getMediaPinCategory,
  getUserPinCategory,
  MAP_PIN_STYLES,
  resolveMediaDistanceMeters,
  resolveUserDistanceMeters,
  type MapPinCategory,
} from "../utils/mapGeometry";
import type { CampusMediaItem, Coordinates, NearbyUser } from "../types";

interface NominatimResult {
  place_id: number;
  display_name: string;
  name?: string;
  type?: string;
  lat: string;
  lon: string;
}

type MapStyle = "streets" | "dark" | "satellite" | "terrain";

interface TileLayerConfig {
  label: string;
  url: string;
  attribution: string;
  maxZoom: number;
  subdomains?: string[];
  isDarkSurface: boolean;
}

const TILE_LAYERS: Record<MapStyle, TileLayerConfig> = {
  streets: {
    label: "Streets",
    url: "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
    maxZoom: 20,
    subdomains: ["a", "b", "c", "d"],
    isDarkSurface: false,
  },
  dark: {
    label: "Dark",
    url: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
    maxZoom: 20,
    subdomains: ["a", "b", "c", "d"],
    isDarkSurface: true,
  },
  satellite: {
    label: "Satellite",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri",
    maxZoom: 19,
    isDarkSurface: true,
  },
  terrain: {
    label: "Terrain",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri &mdash; Esri, USGS, NOAA",
    maxZoom: 19,
    isDarkSurface: false,
  },
};

const SVG_NS = "http://www.w3.org/2000/svg";

function createStaticSvgIcon(kind: "camera" | "reel" | "star"): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");

  if (kind === "camera") {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute(
      "d",
      "M3.5 6.75A1.75 1.75 0 0 1 5.25 5h1.2l.85-1.2a1 1 0 0 1 .82-.43h3.76a1 1 0 0 1 .82.43L13.55 5h1.2a1.75 1.75 0 0 1 1.75 1.75v7A1.75 1.75 0 0 1 14.75 15.5h-9.5A1.75 1.75 0 0 1 3.5 13.75v-7Z"
    );
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.7");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);

    const lens = document.createElementNS(SVG_NS, "circle");
    lens.setAttribute("cx", "10");
    lens.setAttribute("cy", "10.2");
    lens.setAttribute("r", "2.4");
    lens.setAttribute("stroke", "currentColor");
    lens.setAttribute("stroke-width", "1.7");
    svg.appendChild(lens);
  } else if (kind === "reel") {
    const play = document.createElementNS(SVG_NS, "path");
    play.setAttribute("d", "M7 5.2L15.2 10L7 14.8V5.2Z");
    play.setAttribute("fill", "currentColor");
    play.setAttribute("stroke", "currentColor");
    play.setAttribute("stroke-width", "1.2");
    play.setAttribute("stroke-linejoin", "round");
    svg.appendChild(play);
  } else {
    const star = document.createElementNS(SVG_NS, "path");
    star.setAttribute(
      "d",
      "M10 2.6l2.15 4.35 4.8.7-3.47 3.38.82 4.78L10 13.55l-4.3 2.26.82-4.78L3.05 7.65l4.8-.7L10 2.6Z"
    );
    star.setAttribute("fill", "currentColor");
    svg.appendChild(star);
  }

  return svg;
}

function createColorCodedPinElement(options: {
  category: MapPinCategory;
  glyphText?: string;
  glyphIcon?: "camera" | "reel" | "star";
  distanceLabel?: string | null;
  ariaLabel: string;
}): HTMLDivElement {
  const styleMeta = MAP_PIN_STYLES[options.category];
  const root = document.createElement("div");
  root.className = `cr-pin ${styleMeta.cssClass}`;
  root.dataset.pinCategory = options.category;
  root.setAttribute("aria-label", options.ariaLabel);

  const head = document.createElement("div");
  head.className = "cr-pin-head";

  if (options.glyphIcon) {
    head.appendChild(createStaticSvgIcon(options.glyphIcon));
  } else {
    const labelSpan = document.createElement("span");
    labelSpan.className = "cr-pin-glyph";
    labelSpan.textContent = options.glyphText ?? "?";
    head.appendChild(labelSpan);
  }
  root.appendChild(head);

  const stem = document.createElement("div");
  stem.className = "cr-pin-stem";
  stem.setAttribute("aria-hidden", "true");
  root.appendChild(stem);

  if (options.distanceLabel) {
    const badge = document.createElement("span");
    badge.className = "cr-pin-distance";
    badge.dataset.distanceBadge = "true";
    badge.textContent = options.distanceLabel;
    root.appendChild(badge);
  }

  return root;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function getCircleThemeColors(isDarkSurface: boolean) {
  if (isDarkSurface) {
    return {
      stroke: "#60a5fa",
      fill: "#3b82f6",
      fillOpacity: 0.14,
      pulseStroke: "#93c5fd",
      pulseFill: "#60a5fa",
    };
  }
  return {
    stroke: "#2563eb",
    fill: "#3b82f6",
    fillOpacity: 0.1,
    pulseStroke: "#2563eb",
    pulseFill: "#3b82f6",
  };
}

interface CampusMapProps {
  coords: Coordinates;
  radius: number;
  nearbyUsers: NearbyUser[];
  mediaItems: CampusMediaItem[];
  isDemoMode: boolean;
  onMoveDemoCoords?: (next: Coordinates) => void;
  onOpenChatWithUser: (user: NearbyUser) => void;
  onBlockUser?: (user: NearbyUser) => void;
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
  onBlockUser,
  onOpenMediaItem,
}: Readonly<CampusMapProps>) {
  const { isDark } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayersRef = useRef<Record<MapStyle, L.TileLayer> | null>(null);
  const selfMarkerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const pulseRing1Ref = useRef<L.Circle | null>(null);
  const pulseRing2Ref = useRef<L.Circle | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const searchMarkerRef = useRef<L.Marker | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const prevRadiusRef = useRef<number>(radius);
  const prevCoordsRef = useRef<Coordinates>(coords);
  const prevIsDarkRef = useRef<boolean>(isDark);
  const fitDebounceRef = useRef<number | null>(null);

  const [mapStyle, setMapStyle] = useState<MapStyle>(() => (isDark ? "dark" : "streets"));
  const [legendOpen, setLegendOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [entityFilters, setEntityFilters] = useState<MapEntityFilters>(() => loadMapFilters());
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<NominatimResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [hasSearchPin, setHasSearchPin] = useState(false);

  const isDarkMapSurface = TILE_LAYERS[mapStyle].isDarkSurface;

  // Automatically switch between clean Streets (Voyager) and Dark (Dark Matter) when app theme toggles
  useEffect(() => {
    if (prevIsDarkRef.current === isDark) return;
    prevIsDarkRef.current = isDark;
    setMapStyle((current) => {
      if (isDark && current === "streets") return "dark";
      if (!isDark && current === "dark") return "streets";
      return current;
    });
  }, [isDark]);

  const toggleEntityFilter = (key: keyof MapEntityFilters) => {
    setEntityFilters((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      saveMapFilters(next);
      return next;
    });
  };

  const applyEntityFilters = (next: MapEntityFilters) => {
    setEntityFilters(next);
    saveMapFilters(next);
  };

  const filteredMapUsers = useMemo(
    () => filterMapNearbyUsers(nearbyUsers, entityFilters),
    [nearbyUsers, entityFilters]
  );

  const filteredMapMedia = useMemo(
    () => filterMapMediaItems(mediaItems, entityFilters),
    [mediaItems, entityFilters]
  );

  const entityCounts = useMemo(() => {
    let namedUsers = 0;
    let anonymousUsers = 0;
    for (const user of nearbyUsers) {
      if (typeof user.latitude !== "number" || typeof user.longitude !== "number") continue;
      if (user.isAnonymous) {
        anonymousUsers += 1;
      } else {
        namedUsers += 1;
      }
    }
    let photos = 0;
    let reels = 0;
    for (const item of mediaItems) {
      if (typeof item.latitude !== "number" || typeof item.longitude !== "number") continue;
      if (item.kind === "reel") {
        reels += 1;
      } else {
        photos += 1;
      }
    }
    return { namedUsers, anonymousUsers, photos, reels };
  }, [nearbyUsers, mediaItems]);

  const hiddenFilterCount = useMemo(
    () => countHiddenMapFilters(entityFilters),
    [entityFilters]
  );

  // Keep latest callbacks in refs so map click handlers never go stale
  const onMoveRef = useRef(onMoveDemoCoords);
  const isDemoRef = useRef(isDemoMode);
  const onChatRef = useRef(onOpenChatWithUser);
  const onBlockRef = useRef(onBlockUser);
  const onMediaRef = useRef(onOpenMediaItem);
  onMoveRef.current = onMoveDemoCoords;
  isDemoRef.current = isDemoMode;
  onChatRef.current = onOpenChatWithUser;
  onBlockRef.current = onBlockUser;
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

    const createTileLayer = (cfg: TileLayerConfig) =>
      L.tileLayer(cfg.url, {
        attribution: cfg.attribution,
        maxZoom: cfg.maxZoom,
        ...(cfg.subdomains ? { subdomains: cfg.subdomains } : {}),
      });

    const layers: Record<MapStyle, L.TileLayer> = {
      streets: createTileLayer(TILE_LAYERS.streets),
      dark: createTileLayer(TILE_LAYERS.dark),
      satellite: createTileLayer(TILE_LAYERS.satellite),
      terrain: createTileLayer(TILE_LAYERS.terrain),
    };

    layers[mapStyle].addTo(map);
    baseLayersRef.current = layers;

    L.control
      .layers(
        {
          [TILE_LAYERS.streets.label]: layers.streets,
          [TILE_LAYERS.dark.label]: layers.dark,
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

    // Self location marker with concentric live beacon pulse
    const selfIcon = L.divIcon({
      className: "cr-map-self-pin",
      html: `<div class="cr-self-beacon" aria-label="Your location"><span class="cr-self-pulse"></span><span class="cr-self-ring"><span class="cr-self-core"></span></span></div>`,
      iconSize: [36, 36],
      iconAnchor: [18, 18],
    });

    selfMarkerRef.current = L.marker([coords.latitude, coords.longitude], {
      icon: selfIcon,
      zIndexOffset: 500,
    }).addTo(map);

    const circleTheme = getCircleThemeColors(TILE_LAYERS[mapStyle].isDarkSurface);
    const radiusRenderer = L.svg({ padding: 0.5 });

    // Animated staggered SVG pulse rings synced to the user's geographic radius
    pulseRing1Ref.current = L.circle([coords.latitude, coords.longitude], {
      radius,
      renderer: radiusRenderer,
      color: circleTheme.pulseStroke,
      weight: 2,
      opacity: 0.75,
      fillColor: circleTheme.pulseFill,
      fillOpacity: 0.14,
      interactive: false,
      className: "cr-radius-pulse cr-radius-pulse-1",
    });

    pulseRing2Ref.current = L.circle([coords.latitude, coords.longitude], {
      radius,
      renderer: radiusRenderer,
      color: circleTheme.pulseStroke,
      weight: 1.75,
      opacity: 0.65,
      fillColor: circleTheme.pulseFill,
      fillOpacity: 0.1,
      interactive: false,
      className: "cr-radius-pulse cr-radius-pulse-2",
    });

    // Main outer radius boundary circle
    circleRef.current = L.circle([coords.latitude, coords.longitude], {
      radius,
      renderer: radiusRenderer,
      color: circleTheme.stroke,
      weight: 2,
      opacity: 0.85,
      dashArray: "6 5",
      fillColor: circleTheme.fill,
      fillOpacity: circleTheme.fillOpacity,
      interactive: false,
      className: "cr-radius-boundary",
    });

    if (entityFilters.radiusRing) {
      pulseRing1Ref.current.addTo(map);
      pulseRing2Ref.current.addTo(map);
      circleRef.current.addTo(map);
    }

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

    // Frame the initial radius cleanly once layout settles
    const initialBounds = computeRadiusBounds(coords, radius);
    map.fitBounds(initialBounds, {
      paddingTopLeft: [28, 62],
      paddingBottomRight: [28, 36],
      maxZoom: 19,
      animate: false,
    });

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
      map.fitBounds(computeRadiusBounds(coords, radius), {
        paddingTopLeft: [28, 62],
        paddingBottomRight: [28, 36],
        maxZoom: 19,
        animate: false,
      });
    }, 160);

    return () => {
      window.clearTimeout(resizeTimer);
      if (fitDebounceRef.current !== null) {
        window.clearTimeout(fitDebounceRef.current);
        fitDebounceRef.current = null;
      }
      searchAbortRef.current?.abort();
      searchMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
      baseLayersRef.current = null;
      selfMarkerRef.current = null;
      circleRef.current = null;
      pulseRing1Ref.current = null;
      pulseRing2Ref.current = null;
      markersLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap active tile layer & adapt circle palette when mapStyle changes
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

    const circleTheme = getCircleThemeColors(TILE_LAYERS[mapStyle].isDarkSurface);
    circleRef.current?.setStyle({
      color: circleTheme.stroke,
      fillColor: circleTheme.fill,
      fillOpacity: circleTheme.fillOpacity,
    });
    pulseRing1Ref.current?.setStyle({
      color: circleTheme.pulseStroke,
      fillColor: circleTheme.pulseFill,
    });
    pulseRing2Ref.current?.setStyle({
      color: circleTheme.pulseStroke,
      fillColor: circleTheme.pulseFill,
    });
  }, [mapStyle]);

  // Update center marker, radius circle, pulse rings, and smooth zoom-to-fit on radius changes
  useEffect(() => {
    const map = mapRef.current;
    const selfMarker = selfMarkerRef.current;
    const mainCircle = circleRef.current;
    const pulse1 = pulseRing1Ref.current;
    const pulse2 = pulseRing2Ref.current;
    if (!map || !selfMarker || !mainCircle || !pulse1 || !pulse2) return;

    const latLng: [number, number] = [coords.latitude, coords.longitude];
    selfMarker.setLatLng(latLng);
    mainCircle.setLatLng(latLng);
    mainCircle.setRadius(radius);
    pulse1.setLatLng(latLng);
    pulse1.setRadius(radius);
    pulse2.setLatLng(latLng);
    pulse2.setRadius(radius);

    const ringLayers = [pulse1, pulse2, mainCircle];
    if (entityFilters.radiusRing) {
      for (const ring of ringLayers) {
        if (!map.hasLayer(ring)) {
          ring.addTo(map);
        }
      }
    } else {
      for (const ring of ringLayers) {
        if (map.hasLayer(ring)) {
          map.removeLayer(ring);
        }
      }
    }

    const radiusChanged = prevRadiusRef.current !== radius;
    const coordsChanged =
      prevCoordsRef.current.latitude !== coords.latitude ||
      prevCoordsRef.current.longitude !== coords.longitude;

    prevRadiusRef.current = radius;
    prevCoordsRef.current = coords;

    if (radiusChanged) {
      if (fitDebounceRef.current !== null) {
        window.clearTimeout(fitDebounceRef.current);
      }
      fitDebounceRef.current = window.setTimeout(() => {
        fitDebounceRef.current = null;
        if (!mapRef.current) return;
        const bounds = computeRadiusBounds(coords, radius);
        const reduced = prefersReducedMotion();
        mapRef.current.flyToBounds(bounds, {
          paddingTopLeft: [28, 62],
          paddingBottomRight: [28, 36],
          maxZoom: 19,
          animate: !reduced,
          duration: reduced ? 0 : 0.65,
          easeLinearity: 0.25,
        });
      }, 110);
    } else if (coordsChanged) {
      map.panTo(latLng, {
        animate: !prefersReducedMotion(),
        duration: 0.45,
      });
    }
  }, [coords.latitude, coords.longitude, radius, entityFilters.radiusRing]);

  // Render filtered nearby user pins and campus drop pins with color-coding & distance badges
  useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const user of filteredMapUsers) {
      if (typeof user.latitude !== "number" || typeof user.longitude !== "number") continue;

      const displayName = user.isAnonymous ? user.username : user.fullName || user.username;
      const initials = (user.fullName || user.username).trim().slice(0, 2).toUpperCase();
      const distanceMeters = resolveUserDistanceMeters(coords, user);
      const distanceBadge = formatMapDistance(distanceMeters);
      const category = getUserPinCategory(user);

      const pinEl = createColorCodedPinElement({
        category,
        glyphText: user.isAnonymous ? "?" : initials,
        distanceLabel: distanceBadge,
        ariaLabel: `${displayName}${distanceBadge ? `, ${distanceBadge} away` : ""}`,
      });

      const icon = L.divIcon({
        className: "cr-map-div-icon",
        html: pinEl,
        iconSize: [58, 62],
        iconAnchor: [29, 41],
        popupAnchor: [0, -40],
      });

      const popupRoot = document.createElement("div");
      popupRoot.className = "cr-map-popup";

      const title = document.createElement("strong");
      title.textContent = displayName;
      popupRoot.appendChild(title);

      const meta = document.createElement("div");
      meta.className = "cr-map-popup-meta";
      const genderLabel =
        user.gender === "male"
          ? "♂ Male"
          : user.gender === "female"
          ? "♀ Female"
          : "";
      const tags =
        Array.isArray(user.activityTags) && user.activityTags.length > 0
          ? user.activityTags
          : user.vibe
          ? [user.vibe]
          : [];
      meta.textContent = [
        distanceBadge ? `${distanceBadge} away` : `${user.distance}m away`,
        genderLabel,
        user.isAnonymous ? "Anonymous" : "Profile",
      ]
        .filter(Boolean)
        .join(" · ");
      popupRoot.appendChild(meta);

      if (tags.length > 0) {
        const tagRow = document.createElement("div");
        tagRow.className = "cr-map-popup-tags";
        for (const tag of tags.slice(0, 3)) {
          const chip = document.createElement("span");
          chip.className = "cr-map-popup-chip";
          chip.textContent = tag;
          tagRow.appendChild(chip);
        }
        popupRoot.appendChild(tagRow);
      }

      if (!user.isAnonymous && user.bio) {
        const bioEl = document.createElement("p");
        bioEl.className = "cr-map-popup-bio";
        bioEl.textContent = user.bio;
        popupRoot.appendChild(bioEl);
      }

      const actionsRow = document.createElement("div");
      actionsRow.className = "cr-map-popup-actions";

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cr-map-popup-btn";
      btn.textContent = "Chat anonymously";
      btn.addEventListener("click", () => {
        onChatRef.current(user);
      });
      actionsRow.appendChild(btn);

      if (onBlockRef.current) {
        const blockBtn = document.createElement("button");
        blockBtn.type = "button";
        blockBtn.className = "cr-map-popup-btn-danger";
        blockBtn.textContent = "Block";
        blockBtn.setAttribute("aria-label", `Block ${displayName}`);
        blockBtn.addEventListener("click", () => {
          onBlockRef.current?.(user);
        });
        actionsRow.appendChild(blockBtn);
      }

      popupRoot.appendChild(actionsRow);

      L.marker([user.latitude, user.longitude], { icon, riseOnHover: true })
        .bindPopup(popupRoot, { maxWidth: 245 })
        .addTo(layer);
    }

    for (const item of filteredMapMedia.slice(0, 12)) {
      if (typeof item.latitude !== "number" || typeof item.longitude !== "number") continue;

      const distanceMeters = resolveMediaDistanceMeters(coords, item);
      const distanceBadge = formatMapDistance(distanceMeters);
      const category = getMediaPinCategory(item);

      const pinEl = createColorCodedPinElement({
        category,
        glyphIcon: item.kind === "reel" ? "reel" : "camera",
        distanceLabel: distanceBadge,
        ariaLabel: `${item.kind === "reel" ? "Media reel" : "Campus photo"} at ${item.spotLabel}${
          distanceBadge ? `, ${distanceBadge} away` : ""
        }`,
      });

      const icon = L.divIcon({
        className: "cr-map-div-icon",
        html: pinEl,
        iconSize: [58, 62],
        iconAnchor: [29, 41],
        popupAnchor: [0, -40],
      });

      const popupRoot = document.createElement("div");
      popupRoot.className = "cr-map-popup";

      const title = document.createElement("strong");
      title.textContent = `${item.kind === "reel" ? "Campus Reel" : "Campus Photo"} · ${item.spotLabel}`;
      popupRoot.appendChild(title);

      const meta = document.createElement("div");
      meta.className = "cr-map-popup-meta";
      meta.textContent = `${item.author}${distanceBadge ? ` · ${distanceBadge} away` : ""}`;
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

      L.marker([item.latitude, item.longitude], { icon, riseOnHover: true })
        .bindPopup(popupRoot, { maxWidth: 230 })
        .addTo(layer);
    }
  }, [filteredMapUsers, filteredMapMedia, coords.latitude, coords.longitude]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    const reduced = prefersReducedMotion();
    map.flyToBounds(computeRadiusBounds(coords, radius), {
      paddingTopLeft: [28, 62],
      paddingBottomRight: [28, 36],
      maxZoom: 19,
      animate: !reduced,
      duration: reduced ? 0 : 0.65,
      easeLinearity: 0.25,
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

    const distanceMeters = computeDistanceMeters(coords, {
      latitude: lat,
      longitude: lon,
    });
    const distanceBadge = formatMapDistance(distanceMeters);

    const pinEl = createColorCodedPinElement({
      category: "search",
      glyphIcon: "star",
      distanceLabel: distanceBadge,
      ariaLabel: `${primaryName}${distanceBadge ? `, ${distanceBadge} away` : ""}`,
    });

    const icon = L.divIcon({
      className: "cr-map-div-icon",
      html: pinEl,
      iconSize: [58, 62],
      iconAnchor: [29, 41],
      popupAnchor: [0, -40],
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
    coordsMeta.textContent = [
      distanceBadge ? `${distanceBadge} away` : "",
      `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
    ]
      .filter(Boolean)
      .join(" · ");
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

    const marker = L.marker([lat, lon], { icon, zIndexOffset: 600, riseOnHover: true })
      .bindPopup(popupRoot, { maxWidth: 250 })
      .addTo(map);
    searchMarkerRef.current = marker;
    setHasSearchPin(true);

    map.flyTo([lat, lon], 17, {
      duration: prefersReducedMotion() ? 0 : 0.85,
    });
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
    <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      {/* Top map controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 px-4 py-2.5 bg-white dark:bg-slate-900">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <MapPin size={14} className="text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
          <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
            {coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)}
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
            ·
          </span>
          <span className="font-mono tabular-nums">{radius}m radius</span>
        </div>

        <div className="flex items-center gap-2">
          <div
            className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5"
            role="group"
            aria-label="Map style"
          >
            {(Object.keys(TILE_LAYERS) as MapStyle[]).map((styleKey) => (
              <button
                key={styleKey}
                type="button"
                aria-pressed={mapStyle === styleKey}
                onClick={() => setMapStyle(styleKey)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mapStyle === styleKey
                    ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {TILE_LAYERS[styleKey].label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleRecenter}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            title="Fit map to your active radius"
          >
            <Crosshair size={14} aria-hidden="true" />
            <span className="hidden sm:inline">Fit radius</span>
          </button>
        </div>
      </div>

      {/* Interactive Leaflet canvas + floating search bar + floating pin legend */}
      <div className={`relative ${isDarkMapSurface ? "cr-map-dark-surface" : "cr-map-light-surface"}`}>
        <div
          ref={containerRef}
          className="w-full h-[340px] lg:h-[520px] z-0"
          aria-label="Interactive nearby campus map"
        />

        {/* Floating Nominatim OpenStreetMap location search */}
        <div
          className="absolute top-3 left-3 right-16 sm:right-auto sm:w-80 z-[410]"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
        >
          <form
            onSubmit={handleSearchSubmit}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200/90 dark:border-slate-700/90 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-2.5 py-1.5 shadow-md focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20"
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
              className="w-full min-w-0 bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
            />
            {searchQuery || hasSearchPin ? (
              <button
                type="button"
                onClick={clearSearch}
                aria-label="Clear location search"
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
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
            <div className="mt-1.5 overflow-hidden rounded-xl border border-slate-200/90 dark:border-slate-700/90 bg-white/98 dark:bg-slate-900/98 backdrop-blur-md shadow-lg">
              {searchError ? (
                <p className="px-3 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                  {searchError}
                </p>
              ) : (
                <ul
                  className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800"
                  role="listbox"
                >
                  {searchResults.map((result) => {
                    const parts = result.display_name.split(",");
                    const primary = result.name?.trim() || parts[0]?.trim() || result.display_name;
                    const secondary = parts.slice(1).join(",").trim();
                    return (
                      <li key={result.place_id}>
                        <button
                          type="button"
                          onClick={() => handleSelectSearchResult(result)}
                          className="w-full flex items-start gap-2 px-3 py-2 text-left hover:bg-blue-50/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          <MapPin
                            size={13}
                            className="text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0"
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {primary}
                            </div>
                            {secondary ? (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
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

        {/* Floating Map Entity Filter Overlay */}
        <div
          className="absolute top-[56px] left-3 z-[405]"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            data-map-filter-trigger="true"
            onClick={() => setFilterOpen((open) => !open)}
            aria-expanded={filterOpen}
            aria-controls="campus-map-filter-panel"
            className={`min-h-[36px] px-3 py-1.5 rounded-xl border backdrop-blur-md shadow-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              filterOpen || hiddenFilterCount > 0
                ? "border-blue-500/80 bg-blue-600 text-white hover:bg-blue-700"
                : "border-slate-200/90 dark:border-slate-700/90 bg-white/95 dark:bg-slate-900/95 text-slate-800 dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800"
            }`}
          >
            <SlidersHorizontal size={13} aria-hidden="true" />
            <span>Map Filters</span>
            {hiddenFilterCount > 0 ? (
              <span className="font-mono tabular-nums text-[11px] opacity-90">
                · {hiddenFilterCount} hidden
              </span>
            ) : null}
          </button>

          {filterOpen ? (
            <section
              id="campus-map-filter-panel"
              aria-label="Map entity visibility filters"
              className="mt-1.5 w-64 max-w-[calc(100vw-2rem)] max-h-[235px] lg:max-h-[410px] flex flex-col rounded-xl border border-slate-200/90 dark:border-slate-700/90 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-xl overflow-hidden text-xs"
            >
              <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Visible on map
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Toggle layers to reduce clutter
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  {hiddenFilterCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => applyEntityFilters({ ...DEFAULT_MAP_FILTERS })}
                      className="px-2 py-1 rounded-md text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60 cursor-pointer"
                    >
                      Show all
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setFilterOpen(false)}
                    aria-label="Close map filters"
                    className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="p-1.5 space-y-0.5 overflow-y-auto min-h-0 flex-1">
                {[
                  {
                    key: "namedUsers" as const,
                    label: "Profile Users",
                    countLabel: String(entityCounts.namedUsers),
                    swatch: (
                      <span
                        aria-hidden="true"
                        className="w-4 h-4 rounded-full bg-blue-600 text-white text-[8px] font-bold flex items-center justify-center ring-2 ring-white dark:ring-slate-900 shrink-0"
                      >
                        AB
                      </span>
                    ),
                  },
                  {
                    key: "anonymousUsers" as const,
                    label: "Anonymous Users",
                    countLabel: String(entityCounts.anonymousUsers),
                    swatch: (
                      <span
                        aria-hidden="true"
                        className="w-4 h-4 rounded-full bg-violet-600 text-white text-[9px] font-bold flex items-center justify-center ring-2 ring-white dark:ring-slate-900 shrink-0"
                      >
                        ?
                      </span>
                    ),
                  },
                  {
                    key: "photos" as const,
                    label: "Campus Photos",
                    countLabel: String(entityCounts.photos),
                    swatch: (
                      <span
                        aria-hidden="true"
                        className="w-4 h-4 rounded-full bg-teal-600 text-white flex items-center justify-center ring-2 ring-white dark:ring-slate-900 shrink-0"
                      >
                        <Camera size={9} />
                      </span>
                    ),
                  },
                  {
                    key: "reels" as const,
                    label: "Media Reels",
                    countLabel: String(entityCounts.reels),
                    swatch: (
                      <span
                        aria-hidden="true"
                        className="w-4 h-4 rounded-full bg-orange-600 text-white flex items-center justify-center ring-2 ring-white dark:ring-slate-900 shrink-0"
                      >
                        <Film size={9} />
                      </span>
                    ),
                  },
                  {
                    key: "radiusRing" as const,
                    label: "Radius Pulse",
                    countLabel: `${radius}m`,
                    swatch: (
                      <span
                        aria-hidden="true"
                        className="w-4 h-4 rounded-full border-2 border-dashed border-blue-500 bg-blue-500/15 shrink-0"
                      />
                    ),
                  },
                ].map((item) => {
                  const enabled = entityFilters[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      data-map-filter-toggle={item.key}
                      onClick={() => toggleEntityFilter(item.key)}
                      className={`w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                        enabled
                          ? "hover:bg-slate-100/80 dark:hover:bg-slate-800/80 text-slate-900 dark:text-slate-100"
                          : "bg-slate-50/80 dark:bg-slate-950/60 hover:bg-slate-100 dark:hover:bg-slate-800/70 text-slate-400 dark:text-slate-500"
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span className={enabled ? "opacity-100" : "opacity-40"}>
                          {item.swatch}
                        </span>
                        <span
                          className={`font-medium truncate ${
                            enabled ? "" : "line-through"
                          }`}
                        >
                          {item.label}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                          {item.countLabel}
                        </span>
                      </span>

                      <span className="inline-flex items-center gap-1.5 shrink-0">
                        {enabled ? (
                          <Eye
                            size={13}
                            className="text-blue-600 dark:text-blue-400"
                            aria-hidden="true"
                          />
                        ) : (
                          <EyeOff
                            size={13}
                            className="text-slate-400 dark:text-slate-500"
                            aria-hidden="true"
                          />
                        )}
                        <span
                          aria-hidden="true"
                          className={`w-7 h-4 rounded-full p-0.5 flex items-center transition-colors ${
                            enabled
                              ? "bg-blue-600 justify-end"
                              : "bg-slate-300 dark:bg-slate-700 justify-start"
                          }`}
                        >
                          <span className="w-3 h-3 rounded-full bg-white shadow-xs" />
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="border-t border-slate-100 dark:border-slate-800 px-2.5 py-2 bg-slate-50/70 dark:bg-slate-950/50 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    applyEntityFilters({
                      namedUsers: true,
                      anonymousUsers: true,
                      photos: false,
                      reels: false,
                      radiusRing: entityFilters.radiusRing,
                    })
                  }
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  People only
                </button>
                <button
                  type="button"
                  onClick={() => applyEntityFilters({ ...DEFAULT_MAP_FILTERS })}
                  disabled={hiddenFilterCount === 0}
                  className="px-2.5 py-1 rounded-md text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  Reset
                </button>
              </div>
            </section>
          ) : null}
        </div>

        <aside
          aria-label="Map pin legend"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="absolute bottom-3 left-3 z-[400] max-w-[230px] rounded-xl border border-slate-200/90 dark:border-slate-700/90 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-md text-xs text-slate-700 dark:text-slate-200"
        >
          <button
            type="button"
            onClick={() => setLegendOpen((open) => !open)}
            aria-expanded={legendOpen}
            className="w-full flex items-center justify-between gap-3 px-3 py-2 font-semibold text-slate-900 dark:text-slate-100 cursor-pointer"
          >
            <span className="whitespace-nowrap">Map Legend</span>
            {legendOpen ? (
              <ChevronDown
                size={14}
                className="text-slate-500 dark:text-slate-400 shrink-0"
                aria-hidden="true"
              />
            ) : (
              <ChevronUp
                size={14}
                className="text-slate-500 dark:text-slate-400 shrink-0"
                aria-hidden="true"
              />
            )}
          </button>

          {legendOpen ? (
            <ul className="border-t border-slate-100 dark:border-slate-800 px-3 py-2 space-y-1.5">
              <li className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="w-4 h-4 rounded-full bg-blue-600/20 flex items-center justify-center shrink-0"
                >
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-600 border border-white" />
                </span>
                <span className="text-slate-700 dark:text-slate-200">Your location &amp; pulse</span>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => toggleEntityFilter("namedUsers")}
                  className={`w-full flex items-center justify-between gap-2 text-left cursor-pointer ${
                    entityFilters.namedUsers ? "" : "opacity-50"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="w-4 h-4 rounded-full bg-blue-600 text-white text-[8px] font-bold flex items-center justify-center shrink-0"
                    >
                      AB
                    </span>
                    <span
                      className={
                        entityFilters.namedUsers
                          ? "text-slate-700 dark:text-slate-200"
                          : "line-through text-slate-500 dark:text-slate-400"
                      }
                    >
                      Profile users
                    </span>
                  </span>
                  {!entityFilters.namedUsers ? (
                    <span className="text-[10px] text-slate-400">Off</span>
                  ) : null}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => toggleEntityFilter("anonymousUsers")}
                  className={`w-full flex items-center justify-between gap-2 text-left cursor-pointer ${
                    entityFilters.anonymousUsers ? "" : "opacity-50"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="w-4 h-4 rounded-full bg-violet-600 text-white text-[9px] font-bold flex items-center justify-center shrink-0"
                    >
                      ?
                    </span>
                    <span
                      className={
                        entityFilters.anonymousUsers
                          ? "text-slate-700 dark:text-slate-200"
                          : "line-through text-slate-500 dark:text-slate-400"
                      }
                    >
                      Anonymous users
                    </span>
                  </span>
                  {!entityFilters.anonymousUsers ? (
                    <span className="text-[10px] text-slate-400">Off</span>
                  ) : null}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => toggleEntityFilter("photos")}
                  className={`w-full flex items-center justify-between gap-2 text-left cursor-pointer ${
                    entityFilters.photos ? "" : "opacity-50"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="w-4 h-4 rounded-full bg-teal-600 text-white flex items-center justify-center shrink-0"
                    >
                      <Camera size={9} />
                    </span>
                    <span
                      className={
                        entityFilters.photos
                          ? "text-slate-700 dark:text-slate-200"
                          : "line-through text-slate-500 dark:text-slate-400"
                      }
                    >
                      Campus photos
                    </span>
                  </span>
                  {!entityFilters.photos ? (
                    <span className="text-[10px] text-slate-400">Off</span>
                  ) : null}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => toggleEntityFilter("reels")}
                  className={`w-full flex items-center justify-between gap-2 text-left cursor-pointer ${
                    entityFilters.reels ? "" : "opacity-50"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="w-4 h-4 rounded-full bg-orange-600 text-white flex items-center justify-center shrink-0"
                    >
                      <Film size={9} />
                    </span>
                    <span
                      className={
                        entityFilters.reels
                          ? "text-slate-700 dark:text-slate-200"
                          : "line-through text-slate-500 dark:text-slate-400"
                      }
                    >
                      Media reels
                    </span>
                  </span>
                  {!entityFilters.reels ? (
                    <span className="text-[10px] text-slate-400">Off</span>
                  ) : null}
                </button>
              </li>
              <li className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="w-4 h-4 rounded-full bg-emerald-600 text-white text-[9px] font-bold flex items-center justify-center shrink-0"
                >
                  ★
                </span>
                <span className="text-slate-700 dark:text-slate-200">Searched location</span>
              </li>
            </ul>
          ) : null}
        </aside>
      </div>

      {/* Compact legend footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 px-4 py-2 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <Layers size={13} className="text-slate-400 dark:text-slate-500" aria-hidden="true" />
            {mapStyle === "dark"
              ? "CARTO Dark Matter map"
              : mapStyle === "streets"
              ? "CARTO Voyager / OSM map"
              : "Esri live map"}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {hiddenFilterCount > 0
              ? `${filteredMapUsers.length}/${nearbyUsers.length} nearby · ${filteredMapMedia.length}/${mediaItems.length} campus drops`
              : `${nearbyUsers.length} nearby · ${mediaItems.length} campus drops`}
          </span>
          {hiddenFilterCount > 0 ? (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => applyEntityFilters({ ...DEFAULT_MAP_FILTERS })}
                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Show all layers
              </button>
            </>
          ) : null}
        </div>
        {isDemoMode ? (
          <span className="text-blue-700 dark:text-blue-400 font-medium">
            Tap anywhere on the map to move your demo pin
          </span>
        ) : null}
      </div>
    </div>
  );
}
