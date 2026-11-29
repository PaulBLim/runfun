import { createRouteMap, formatMinutes, formatPace } from "./run-ui.js";

const historyPanel = document.querySelector("#run-history");
const historyMessage = document.querySelector("#history-message");
const historyEntries = document.querySelector("#history-entries");
const savedRunRequests = new Map();
const historyMaps = new Set();
let historyVersion = 0;

async function getHistoryJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function getSavedRun(id) {
  if (!savedRunRequests.has(id)) {
    const request = getHistoryJson(`/runs/${encodeURIComponent(id)}`).catch(error => {
      savedRunRequests.delete(id);
      throw error;
    });
    savedRunRequests.set(id, request);
  }

  return savedRunRequests.get(id);
}

function historyPace(run) {
  return formatPace(run.summary.average_pace_minutes_per_km);
}

function addHistoryStat(list, label, value) {
  const stat = document.createElement("div");
  const term = document.createElement("dt");
  const description = document.createElement("dd");
  term.textContent = label;
  description.textContent = value;
  stat.append(term, description);
  list.append(stat);
}

function showSavedRoute(container, points) {
  if (!points.length || !globalThis.L) {
    const message = document.createElement("p");
    message.className = "inline-message";
    message.textContent = points.length
      ? "Map unavailable."
      : "No GPS points were saved for this run.";
    container.append(message);
    return null;
  }

  const mapElement = document.createElement("div");
  mapElement.className = "history-route";
  mapElement.setAttribute("role", "region");
  mapElement.setAttribute("aria-label", "Saved run route");
  container.append(mapElement);

  const coordinates = points.map(point => [point.latitude, point.longitude]);
  const map = createRouteMap(mapElement, coordinates[0], 16);
  historyMaps.add(map);
  const route = L.polyline(coordinates, { color: "#2563eb", weight: 4 }).addTo(map);
  L.circleMarker(coordinates[coordinates.length - 1], { radius: 6 }).addTo(map);
  if (coordinates.length > 1) {
    map.fitBounds(route.getBounds(), { padding: [20, 20], maxZoom: 17 });
  }
  return map;
}

function createHistoryEntry(savedRun) {
  const entry = document.createElement("details");
  const header = document.createElement("summary");
  const date = document.createElement("time");
  const pace = document.createElement("span");
  const detail = document.createElement("div");

  entry.className = "history-entry";
  entry.setAttribute("name", "saved-run");
  date.className = "history-date";
  date.dateTime = savedRun.finished_at;
  date.textContent = new Date(savedRun.finished_at).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  });
  pace.className = "history-pace";
  pace.textContent = "Loading pace…";
  detail.className = "history-detail";

  header.append(date, pace);
  entry.append(header, detail);

  let rendered = false;
  let map = null;
  entry.addEventListener("toggle", async () => {
    if (!entry.open) return;

    if (rendered) {
      if (map) map.invalidateSize({ pan: false });
      return;
    }

    detail.textContent = "Loading run…";
    try {
      const run = await getSavedRun(savedRun.id);
      if (!historyPanel.open || !entry.open || !entry.isConnected) return;

      const stats = document.createElement("dl");
      stats.className = "history-stats";
      addHistoryStat(stats, "Distance", `${run.summary.distance_km.toFixed(3)} km`);
      addHistoryStat(stats, "Elapsed time", formatMinutes(run.summary.elapsed_time_minutes, Math.floor));
      addHistoryStat(stats, "Average pace", historyPace(run));
      pace.textContent = historyPace(run);
      detail.replaceChildren(stats);
      map = showSavedRoute(detail, run.points);
      rendered = true;
    } catch (error) {
      detail.textContent = `Could not load this run. ${error.message}`;
    }
  });

  return { entry, pace, id: savedRun.id };
}

async function loadRunHistory() {
  const version = ++historyVersion;
  historyMessage.textContent = "Loading runs…";
  for (const map of historyMaps) map.remove();
  historyMaps.clear();
  historyEntries.replaceChildren();

  try {
    const runs = await getHistoryJson("/runs?finished_only=true");
    if (version !== historyVersion) return;

    const rows = runs.map(createHistoryEntry);
    historyEntries.append(...rows.map(row => row.entry));
    historyMessage.textContent = rows.length ? "" : "No finished runs yet.";

    for (let index = 0; index < rows.length; index += 4) {
      if (version !== historyVersion) return;

      await Promise.all(rows.slice(index, index + 4).map(async row => {
        try {
          row.pace.textContent = historyPace(await getSavedRun(row.id));
        } catch {
          row.pace.textContent = "Pace unavailable";
        }
      }));
    }
  } catch (error) {
    if (version === historyVersion) {
      historyMessage.textContent = `Could not load run history. ${error.message}`;
    }
  }
}

historyPanel.addEventListener("toggle", () => {
  if (historyPanel.open) loadRunHistory();
  else historyVersion += 1;
});

document.addEventListener("runfinished", () => {
  if (historyPanel.open) loadRunHistory();
});
