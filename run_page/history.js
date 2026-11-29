const historyList = document.querySelector("#history-list");
const message = document.querySelector("#history-message");
const details = document.querySelector("#run-details");

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function formatTime(totalSeconds) {
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function drawSavedRoute(points) {
  if (points.length === 0) {
    document.querySelector("#no-route").hidden = false;
    return;
  }

  const coordinates = points.map(point => [point.latitude, point.longitude]);
  document.querySelector("#history-map").hidden = false;
  const map = L.map("history-map").setView(coordinates[0], 16);

  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);

  const route = L.polyline(coordinates, { color: "#2563eb", weight: 4 })
    .addTo(map);

  L.circleMarker(coordinates[coordinates.length - 1], { radius: 6 })
    .addTo(map);

  if (coordinates.length > 1) {
    map.fitBounds(route.getBounds(), { padding: [20, 20], maxZoom: 17 });
  }
}

async function loadHistory() {
  try {
    const runs = await getJson("/runs?finished_only=true");
    const selectedId = new URLSearchParams(window.location.search).get("run");

    for (const run of runs) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = `?run=${encodeURIComponent(run.id)}`;
      link.textContent = new Date(run.finished_at).toLocaleString();
      if (run.id === selectedId) link.setAttribute("aria-current", "page");
      item.append(link);
      historyList.append(item);
    }

    message.textContent = runs.length === 0 ? "No finished runs yet." : "";

    if (!selectedId) return;

    const run = await getJson(`/runs/${encodeURIComponent(selectedId)}`);
    if (!run.summary) {
      message.textContent = "This run hasn’t finished yet.";
      return;
    }

    const summary = run.summary;
    const pace = summary.average_pace_minutes_per_km;

    document.querySelector("#final-distance").textContent =
      `${summary.distance_km.toFixed(3)} km`;
    document.querySelector("#final-time").textContent =
      formatTime(Math.floor(summary.elapsed_time_minutes * 60));
    document.querySelector("#final-pace").textContent =
      pace === null ? "—" : `${formatTime(Math.round(pace * 60))}/km`;

    details.hidden = false;
    drawSavedRoute(run.points);
  } catch (error) {
    message.textContent = `Could not load run history. ${error.message}`;
  }
}

loadHistory();
