import { createRunAnalysis } from "./history-analysis.js";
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

function createDeleteButton(savedRun, entry, route) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "history-delete";
  button.setAttribute("aria-label", "Delete run");
  button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
      d="M4 7h16M9 7V5h6v2m-8 0 1 13h8l1-13M10 11v6M14 11v6"/>
  </svg>`;

  button.addEventListener("click", async () => {
    if (button.disabled) return;
    if (!window.confirm("Are you sure you want to delete this run?")) return;

    button.disabled = true;
    try {
      const response = await fetch(`/runs/${encodeURIComponent(savedRun.id)}`, { method: "DELETE" });
      if (response.status === 409) throw new Error("This run is not finished.");
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      if (route.map) {
        route.map.remove();
        historyMaps.delete(route.map);
        route.map = null;
      }
      savedRunRequests.delete(savedRun.id);
      if (!entry.isConnected) return;

      entry.remove();
      historyMessage.textContent = historyEntries.childElementCount
        ? ""
        : "No finished runs yet.";
    } catch (error) {
      button.disabled = false;
      if (entry.isConnected) {
        historyMessage.textContent = `Could not delete this run. ${error.message}`;
      }
    }
  });

  return button;
}

function createHistoryEntry(savedRun) {
  const entry = document.createElement("div");
  const details = document.createElement("details");
  const header = document.createElement("summary");
  const date = document.createElement("time");
  const pace = document.createElement("span");
  const detail = document.createElement("div");
  const route = { map: null };

  entry.className = "history-entry";
  details.setAttribute("name", "saved-run");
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
  details.append(header, detail);
  entry.append(details, createDeleteButton(savedRun, entry, route));

  let rendered = false;
  details.addEventListener("toggle", async () => {
    if (!details.open) return;

    if (rendered) {
      if (route.map) route.map.invalidateSize({ pan: false });
      return;
    }

    detail.textContent = "Loading run…";
    try {
      const run = await getSavedRun(savedRun.id);
      if (!historyPanel.open || !details.open || !details.isConnected) return;

      const stats = document.createElement("dl");
      stats.className = "history-stats";
      addHistoryStat(stats, "Distance", `${run.summary.distance_km.toFixed(3)} km`);
      addHistoryStat(stats, "Elapsed time", formatMinutes(run.summary.elapsed_time_minutes, Math.floor));
      addHistoryStat(stats, "Average pace", historyPace(run));
      pace.textContent = historyPace(run);
      detail.replaceChildren(stats);
      route.map = showSavedRoute(detail, run.points);
      detail.append(createRunAnalysis(run));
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
