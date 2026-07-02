import React, { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

interface MiniMapProps {
  latitude: number;
  longitude: number;
}

export function MiniMap({ latitude, longitude }: MiniMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    // Initialize map if not yet initialized
    if (!mapRef.current) {
      mapRef.current = L.map(containerRef.current, {
        zoomControl: false,
        attributionControl: false,
        dragging: false,
        scrollWheelZoom: false,
        doubleClickZoom: false,
        boxZoom: false,
        keyboard: false,
        touchZoom: false,
      }).setView([latitude, longitude], 15);

      // Light-themed modern tiles from CartoDB
      L.tileLayer("https://basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
        attribution: "",
        maxZoom: 20,
      }).addTo(mapRef.current);

      // Simple beautiful pulsing red marker
      const customIcon = L.divIcon({
        className: "custom-map-marker",
        html: `
          <div class="relative flex items-center justify-center">
            <div class="absolute w-6 h-6 bg-red-500/30 rounded-full animate-ping"></div>
            <div class="relative w-3.5 h-3.5 bg-red-500 border-2 border-white rounded-full shadow-md"></div>
          </div>
        `,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      markerRef.current = L.marker([latitude, longitude], { icon: customIcon }).addTo(mapRef.current);
    } else {
      // If already initialized, update view and marker position
      mapRef.current.setView([latitude, longitude], 15);
      if (markerRef.current) {
        markerRef.current.setLatLng([latitude, longitude]);
      }
    }

    // Handle container resizing
    const resizeObserver = new ResizeObserver(() => {
      mapRef.current?.invalidateSize();
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
    };
  }, [latitude, longitude]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markerRef.current = null;
      }
    };
  }, []);

  return (
    <div 
      ref={containerRef} 
      className="w-full h-full bg-zinc-900 overflow-hidden"
      style={{ isolation: "isolate" }}
    />
  );
}
