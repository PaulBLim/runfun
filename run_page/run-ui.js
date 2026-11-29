export function formatMinutes(decimalMinutes, roundSeconds = Math.round) {
  const totalSeconds = roundSeconds(decimalMinutes * 60);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export function formatPace(minutesPerKm) {
  if (!Number.isFinite(minutesPerKm)) return "—";
  return `${formatMinutes(minutesPerKm)}/km`;
}

export function createRouteMap(container, center, zoom) {
  const leaflet = globalThis.L;
  if (!leaflet) throw new Error("Leaflet is unavailable.");

  const map = leaflet.map(container).setView(center, zoom);
  leaflet.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  return map;
}
