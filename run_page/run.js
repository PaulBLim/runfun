import { createRouteMap, formatMinutes, formatPace } from "./run-ui.js";

const form = document.querySelector("#goal-form");
const startButton = document.querySelector("#start");
const stopButton = document.querySelector("#stop");
const message = document.querySelector("#message");
const distance = document.querySelector("#distance");
const paceLabel = document.querySelector("#pace-label");
const paceValue = document.querySelector("#pace-value");
const requiredPace = document.querySelector("#required-pace");
const elapsedTime = document.querySelector("#elapsed-time");
const targetTimePassed = document.querySelector("#target-time-passed");

const planDisclosure = document.querySelector("#preview-plan");
const planMessage = document.querySelector("#plan-message");
const splitList = document.querySelector("#split-list");

const paceStatus = document.querySelector("#pace-status");

const paceStatuses = {
  ahead: { label: "Ahead", tone: "green" },
  on_plan: { label: "On plan", tone: "green" },
  behind: { label: "Behind", tone: "red" },
  goal_reached: { label: "Goal reached", tone: "green" },
  goal_missed: { label: "Goal missed", tone: "red" },
  waiting: { label: "Waiting for movement", tone: "neutral" },
  finished: { label: "Run finished", tone: "neutral" }
};

function setPaceStatus(status) {
  const { label, tone } = paceStatuses[status] ?? paceStatuses.waiting;

  if (paceStatus.textContent !== label) {
    paceStatus.textContent = label;
  }

  paceStatus.dataset.tone = tone;
}

function showCurrentPace(minutesPerKm) {
  paceLabel.textContent = "Current pace";
  paceValue.textContent = formatPace(minutesPerKm);
}

function showAveragePace(minutesPerKm) {
  paceLabel.textContent = "Average pace";
  paceValue.textContent = formatPace(minutesPerKm);
}

function readGoal() {
  const fields = new FormData(form);

  return {
    goal_distance_km: Number(fields.get("distance")),
    goal_time_minutes: Number(fields.get("minutes"))
  };
}

let runMap;
let routeLine;

try {
  runMap = createRouteMap("run-map", [0, 0], 2);
  routeLine = L.polyline([], { color: "#2563eb", weight: 4 }).addTo(runMap);
} catch (error) {
  document.querySelector("#run-map").textContent = "Map unavailable.";
  console.warn("Could not load the route map:", error);
}

let runnerMarker = null;

function drawRoutePoint(latitude, longitude) {
    if (!routeLine) return;

    const position = [latitude, longitude];
  
    routeLine.addLatLng(position);
  
    if (runnerMarker === null) {
      runnerMarker = L.circleMarker(position, {
        radius: 6,
        color: "#ffffff",
        weight: 2,
        fillColor: "#2563eb",
        fillOpacity: 1
      }).addTo(runMap);
  
      runMap.setView(position, 16);
      return;
    }
  
    runnerMarker.setLatLng(position);
  
    if (!runMap.getBounds().contains(position)) {
      runMap.panTo(position);
    }
  }
  
  function resetRoute() {
    routeLine?.setLatLngs([]);
  
    if (runnerMarker !== null) {
      runnerMarker.remove();
      runnerMarker = null;
    }
  }

let activeRun = null;
let timerId = null;

function stopTimer() {
    clearInterval(timerId);
    timerId = null;
  }
  
function startTimer(startedAt, goalMinutes) {
    stopTimer();
  
    const startedAtMs = Date.parse(startedAt);
    const targetMs = goalMinutes * 60_000;
  
    function updateTimer() {
      const elapsedMs = Math.max(0, Date.now() - startedAtMs);
      const totalSeconds = Math.floor(elapsedMs / 1000);
      const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
      const seconds = String(totalSeconds % 60).padStart(2, "0");
      const overTarget = elapsedMs >= targetMs;
  
      elapsedTime.textContent = `${minutes}:${seconds}`;
      elapsedTime.classList.toggle("over-target", overTarget);
      targetTimePassed.hidden = !overTarget;
    }
  
    updateTimer();
    timerId = setInterval(updateTimer, 250);
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    throw new Error(`${url} returned HTTP ${response.status}`);
  }

  return response.json();
}

const cocoaEpochOffsetMs = 978307200000;

function positionTime(timestamp) {
  const now = Date.now();
  if (!Number.isFinite(timestamp)) return now;
  const corrected = timestamp + cocoaEpochOffsetMs;
  return Math.abs(now - corrected) < Math.abs(now - timestamp) ? corrected : timestamp;
}

async function sendPoint(run) {
  if (activeRun !== run || run.sending || !run.latestPoint || run.latestPoint === run.sentPoint) return;

  const point = run.latestPoint;
  const timestamp = positionTime(point.timestamp);
  if (!run.stopping && timestamp - run.lastSentAt < 3000) return;

  run.sending = true;
  run.sentPoint = point;
  run.lastSentAt = timestamp;

  try {
    const update = await postJson(`/runs/${run.id}/points`, {
      latitude: point.coords.latitude,
      longitude: point.coords.longitude,
      accuracy_m: point.coords.accuracy,
      recorded_at: new Date(timestamp).toISOString()
    });

    if (activeRun !== run) return;

    drawRoutePoint(point.coords.latitude, point.coords.longitude);
    distance.textContent = `${update.distance_km.toFixed(3)} km`;
    showCurrentPace(update.progress.current_pace_min_per_km);
    requiredPace.textContent = formatPace(update.progress.required_pace_min_per_km);
    message.textContent = "Tracking your run.";
    const status = update.progress.status;
    setPaceStatus(update.distance_km === 0 && status !== "goal_missed" ? "waiting" : status);
  } catch (error) {
    if (run.sentPoint === point) run.sentPoint = null;
    if (activeRun === run) message.textContent = error.message;
  } finally {
    run.sending = false;
    if (activeRun === run && !run.stopping && run.latestPoint !== point) {
      const wait = Math.max(0, 3000 - (Date.now() - run.lastSentAt));
      run.pendingPoint = wait === 0
        ? sendPoint(run)
        : new Promise(resolve => setTimeout(() => resolve(sendPoint(run)), wait));
    }
  }
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  startButton.disabled = true;
  message.textContent = "Starting run…";

  try {
    if (!navigator.geolocation) {
      throw new Error("Location is unavailable on this page.");
    }

    const goal = readGoal();
    const goalMinutes = goal.goal_time_minutes;
    const { id, started_at: startedAt } = await postJson("/runs", goal);

    const run = { id, goalMinutes, lastSentAt: -Infinity, sending: false, latestPoint: null, sentPoint: null };

    run.watchId = navigator.geolocation.watchPosition(
      point => {
            if (run.stopping) return;
            run.latestPoint = point;
            if (!run.sending) run.pendingPoint = sendPoint(run);
          },
      error => {
        if (activeRun === run) message.textContent = `Location: ${error.message}`;
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
    );

    activeRun = run;
    resetRoute();
    startTimer(startedAt, goalMinutes);
    distance.textContent = "0.000 km";
    showCurrentPace(null);
    requiredPace.textContent = "—";
    setPaceStatus("waiting");
    message.textContent = "Waiting for your first location…";
    stopButton.disabled = false;
  } catch (error) {
    startButton.disabled = false;
    message.textContent = error.message;
  }
});

stopButton.addEventListener("click", async () => {
    const run = activeRun;
    if (!run) return;
  
    run.stopping = true;
    stopButton.disabled = true;
    navigator.geolocation.clearWatch(run.watchId);
    stopTimer();
    message.textContent = "Saving your run…";
  
    try {
      await run.pendingPoint;
      await sendPoint(run);

      const summary = await postJson(`/runs/${run.id}/finish`, {});
  
      distance.textContent = `${summary.distance_km.toFixed(3)} km`;
      showAveragePace(summary.average_pace_minutes_per_km);
      requiredPace.textContent = "—";
  
      const totalSeconds = Math.floor(summary.elapsed_time_minutes * 60);
      const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
      const seconds = String(totalSeconds % 60).padStart(2, "0");
      const overTarget = summary.elapsed_time_minutes >= run.goalMinutes;
  
      elapsedTime.textContent = `${minutes}:${seconds}`;
      elapsedTime.classList.toggle("over-target", overTarget);
      targetTimePassed.hidden = !overTarget;
  
      setPaceStatus("finished");
      activeRun = null;
      startButton.disabled = false;
      message.textContent = summary.distance_km === 0
        ? "Run saved. No distance was recorded."
        : "Run finished.";
      document.dispatchEvent(new Event("runfinished"));
    } catch (error) {
      stopButton.disabled = false;
      message.textContent = `Could not save the finish. Tap Stop to retry. ${error.message}`;
    }
  });

let previewVersion = 0;
let previewTimer;

async function previewPlan() {
  const version = ++previewVersion;
  const goal = readGoal();
  if (!form.checkValidity()) {
    planMessage.textContent = "Enter a valid distance and time to preview your plan.";
    return;
  }

  planMessage.textContent = "Calculating splits…";
  try {
    const { splits } = await postJson("/pace/plan", goal);
    if (version !== previewVersion || !planDisclosure.open) return;

    const items = splits.map(split => {
      const item = document.createElement("li");
      item.textContent = `${split.distance_km} km · ${formatMinutes(split.time_elapsed_minutes)}`;
      return item;
    });

    splitList.replaceChildren(...items);
    planMessage.textContent = items.length ? "" : "No target splits are available.";
  } catch (error) {
    if (version === previewVersion && planDisclosure.open) {
      planMessage.textContent = `Could not load the plan. ${error.message}`;
    }
  }
}

function clearPreview() {
  previewVersion += 1;
  clearTimeout(previewTimer);
  splitList.replaceChildren();
  planMessage.textContent = "";
}

form.addEventListener("input", () => {
  clearPreview();
  if (planDisclosure.open) previewTimer = setTimeout(previewPlan, 250);
});

planDisclosure.addEventListener("toggle", () => {
  clearPreview();
  if (planDisclosure.open) previewPlan();
});
