import { formatMinutes, formatPace } from "./run-ui.js";

const statuses = {
  ahead: { label: "Ahead", tone: "green" },
  on_plan: { label: "On plan", tone: "green" },
  behind: { label: "Behind", tone: "red" },
  goal_reached: { label: "Goal reached", tone: "green" },
  goal_missed: { label: "Goal missed", tone: "red" }
};

function distanceKm(first, second) {
  const earthKm = 6371;
  const radians = Math.PI / 180;
  const lat1 = first.latitude * radians;
  const lat2 = second.latitude * radians;
  const dLat = (second.latitude - first.latitude) * radians;
  const dLon = (second.longitude - first.longitude) * radians;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * earthKm * Math.asin(Math.min(1, Math.sqrt(h)));
}

function minutesBetween(start, end) {
  const elapsed = (Date.parse(end) - Date.parse(start)) / 60000;
  return Number.isFinite(elapsed) ? Math.max(0, elapsed) : null;
}

function clock(minutes) {
  return formatMinutes(Math.abs(minutes), Math.round);
}

function recordedSeries(run) {
  const points = (Array.isArray(run.points) ? run.points : [])
    .filter(point => minutesBetween(run.started_at, point.recorded_at) !== null)
    .sort((first, second) => Date.parse(first.recorded_at) - Date.parse(second.recorded_at));
  const series = [{ minutes: 0, km: 0 }];
  let covered = 0;

  for (let index = 0; index < points.length; index += 1) {
    if (index > 0) covered += distanceKm(points[index - 1], points[index]);
    series.push({
      minutes: minutesBetween(run.started_at, points[index].recorded_at),
      km: covered
    });
  }

  const elapsed = Number(run.summary?.elapsed_time_minutes);
  const distance = Number(run.summary?.distance_km);
  const last = series[series.length - 1];
  if (Number.isFinite(elapsed) && Number.isFinite(distance) && elapsed + 0.001 >= last.minutes) {
    if (elapsed > last.minutes + 0.001 || Math.abs(distance - last.km) > 0.0005) {
      series.push({ minutes: elapsed, km: distance });
    } else {
      last.km = distance;
    }
  }

  return thinSeries(series, 240);
}

function thinSeries(series, maxPoints) {
  if (series.length <= maxPoints) return series;
  const step = (series.length - 1) / (maxPoints - 1);
  return Array.from({ length: maxPoints }, (_, index) => series[Math.round(index * step)]);
}

function plannedSeries(goalKm, goalMin, untilMinutes) {
  const end = Math.max(goalMin, untilMinutes);
  const line = [
    { minutes: 0, km: 0 },
    { minutes: goalMin, km: goalKm }
  ];
  if (end > goalMin) line.push({ minutes: end, km: goalKm });
  return line;
}

function runStatus(goalKm, goalMin, distance, elapsed) {
  const expectedMinutes = goalMin * distance / goalKm;
  const minutesBehind = elapsed - expectedMinutes;
  const remainingKm = goalKm - distance;
  const remainingTime = goalMin - elapsed;

  if (remainingKm <= 0) {
    return { status: remainingTime >= 0 ? "goal_reached" : "goal_missed", minutesBehind, remainingKm, remainingTime };
  }
  if (remainingTime <= 0) {
    return { status: "goal_missed", minutesBehind, remainingKm, remainingTime };
  }
  if (Math.abs(minutesBehind) <= 0.01) {
    return { status: "on_plan", minutesBehind: 0, remainingKm, remainingTime };
  }
  return {
    status: minutesBehind > 0 ? "behind" : "ahead",
    minutesBehind,
    remainingKm,
    remainingTime
  };
}

function verdictFor(progress, distance, elapsed) {
  if (distance <= 0) {
    return elapsed > 0
      ? `No distance was recorded before the clock reached ${clock(elapsed)}.`
      : "No distance or elapsed time was recorded for this run.";
  }
  if (progress.status === "goal_reached") {
    return `You covered the goal distance with ${clock(progress.remainingTime)} remaining.`;
  }
  if (progress.status === "goal_missed" && progress.remainingKm > 0) {
    return `${progress.remainingKm.toFixed(2)} km was still left when the goal time ran out.`;
  }
  if (progress.status === "goal_missed") {
    return `The distance was covered ${clock(-progress.remainingTime)} after the goal.`;
  }
  if (progress.status === "on_plan") {
    return "The distance you covered matches an even pace.";
  }
  const gap = clock(Math.abs(progress.minutesBehind));
  return progress.status === "behind"
    ? `${gap} behind an even pace for the distance you covered.`
    : `${gap} ahead of an even pace for the distance you covered.`;
}

function widestGap(actual, goalKm, goalMin) {
  let worst = null;
  for (const sample of actual) {
    if (sample.minutes <= 0 && sample.km <= 0) continue;
    const expected = Math.min(goalKm, goalKm * sample.minutes / goalMin);
    const gap = sample.km - expected;
    if (!worst || Math.abs(gap) > Math.abs(worst.gap)) {
      worst = { minutes: sample.minutes, gap };
    }
  }
  if (!worst || Math.abs(worst.gap) < 0.05) return "";
  const direction = worst.gap > 0 ? "ahead of" : "behind";
  return `The widest gap was ${Math.abs(worst.gap).toFixed(2)} km ${direction} the plan at ${clock(worst.minutes)}.`;
}

function describeRun(run) {
  const goalKm = Number(run.goal_distance_km);
  const goalMin = Number(run.goal_time_minutes);
  const distance = Number(run.summary?.distance_km);
  const elapsed = Number(run.summary?.elapsed_time_minutes);
  const hasGoal = goalKm > 0 && goalMin > 0;
  const hasResult = Number.isFinite(distance) && Number.isFinite(elapsed);
  const actual = recordedSeries(run);
  const until = actual[actual.length - 1]?.minutes ?? 0;
  const plan = hasGoal ? plannedSeries(goalKm, goalMin, until) : [];

  const end = actual[actual.length - 1] ?? { minutes: 0, km: 0 };
  const coveredKm = Number.isFinite(end.km) ? end.km : 0;
  const coveredMinutes = Number.isFinite(end.minutes) ? end.minutes : 0;

  if (!hasGoal) {
    return {
      badge: null,
      verdict: "This run has no saved goal, so the chart shows only the recorded distance.",
      gap: "",
      goalLabel: "—",
      resultLabel: hasResult ? `${coveredKm.toFixed(3)} km in ${clock(coveredMinutes)}` : "—",
      targetPace: "—",
      actualPace: formatPace(coveredKm > 0 ? coveredMinutes / coveredKm : null),
      plan,
      actual
    };
  }

  const progress = runStatus(goalKm, goalMin, coveredKm, coveredMinutes);
  const pointCount = Array.isArray(run.points) ? run.points.length : 0;
  return {
    badge: statuses[progress.status],
    verdict: verdictFor(progress, coveredKm, coveredMinutes),
    gap: pointCount >= 2 ? widestGap(actual, goalKm, goalMin) : "",
    goalLabel: `${goalKm.toFixed(2)} km in ${clock(goalMin)}`,
    resultLabel: `${coveredKm.toFixed(3)} km in ${clock(coveredMinutes)}`,
    targetPace: formatPace(goalMin / goalKm),
    actualPace: formatPace(coveredKm > 0 ? coveredMinutes / coveredKm : null),
    plan,
    actual
  };
}

function addFact(list, label, value) {
  const stat = document.createElement("div");
  const term = document.createElement("dt");
  const description = document.createElement("dd");
  term.textContent = label;
  description.textContent = value;
  stat.append(term, description);
  list.append(stat);
}

function polylinePoints(series, xFor, yFor) {
  return series
    .filter(point => Number.isFinite(point.minutes) && Number.isFinite(point.km))
    .map(point => `${xFor(point.minutes).toFixed(1)},${yFor(point.km).toFixed(1)}`)
    .join(" ");
}

function createChart(analysis) {
  const width = 360;
  const height = 196;
  const pad = { left: 42, right: 12, top: 16, bottom: 28 };
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;
  const samples = [...analysis.plan, ...analysis.actual];
  const maxMinutes = Math.max(0.5, ...samples.map(point => point.minutes));
  const maxKm = Math.max(0.1, ...samples.map(point => point.km));
  const xFor = minutes => pad.left + (minutes / maxMinutes) * plotWidth;
  const yFor = km => pad.top + plotHeight - (km / maxKm) * plotHeight;
  const kmDigits = maxKm >= 10 ? 1 : maxKm >= 1 ? 2 : 3;

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("class", "run-chart");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", analysis.plan.length
    ? `Distance over time. The plan ends at ${analysis.goalLabel}. The recorded run ends at ${analysis.resultLabel}.`
    : `Distance over time for a recorded run that ends at ${analysis.resultLabel}.`);

  const ticks = [0, 0.5, 1];
  for (const fraction of ticks) {
    const grid = document.createElementNS(svg.namespaceURI, "line");
    const y = yFor(maxKm * fraction);
    grid.setAttribute("x1", pad.left);
    grid.setAttribute("x2", width - pad.right);
    grid.setAttribute("y1", y);
    grid.setAttribute("y2", y);
    grid.setAttribute("class", "chart-grid");
    svg.append(grid);

    const label = document.createElementNS(svg.namespaceURI, "text");
    label.setAttribute("x", pad.left - 6);
    label.setAttribute("y", y + 3);
    label.setAttribute("text-anchor", "end");
    label.setAttribute("class", "chart-label");
    label.textContent = (maxKm * fraction).toFixed(kmDigits);
    svg.append(label);
  }

  for (const fraction of ticks) {
    const label = document.createElementNS(svg.namespaceURI, "text");
    label.setAttribute("x", xFor(maxMinutes * fraction));
    label.setAttribute("y", height - 8);
    label.setAttribute("text-anchor", fraction === 1 ? "end" : fraction === 0 ? "start" : "middle");
    label.setAttribute("class", "chart-label");
    label.textContent = clock(maxMinutes * fraction);
    svg.append(label);
  }

  if (analysis.plan.length) {
    const plan = document.createElementNS(svg.namespaceURI, "polyline");
    plan.setAttribute("class", "chart-plan");
    plan.setAttribute("points", polylinePoints(analysis.plan, xFor, yFor));
    svg.append(plan);
  }

  const actual = document.createElementNS(svg.namespaceURI, "polyline");
  actual.setAttribute("class", "chart-actual");
  actual.setAttribute("points", polylinePoints(analysis.actual, xFor, yFor));
  svg.append(actual);

  const last = analysis.actual[analysis.actual.length - 1];
  if (last) {
    const marker = document.createElementNS(svg.namespaceURI, "circle");
    marker.setAttribute("class", "chart-actual-end");
    marker.setAttribute("cx", xFor(last.minutes));
    marker.setAttribute("cy", yFor(last.km));
    marker.setAttribute("r", 3.5);
    svg.append(marker);
  }

  return svg;
}

function createLegend() {
  const legend = document.createElement("ul");
  legend.className = "chart-legend";
  legend.innerHTML = `<li><i class="plan"></i> Planned pace</li><li><i class="actual"></i> Recorded run</li>`;
  return legend;
}

export function createRunAnalysis(run) {
  const analysis = describeRun(run);
  const disclosure = document.createElement("details");
  const summary = document.createElement("summary");
  const body = document.createElement("div");
  const verdict = document.createElement("p");
  const facts = document.createElement("dl");
  const note = document.createElement("p");

  disclosure.className = "history-more";
  summary.textContent = "View more info";
  body.className = "history-analysis";
  verdict.className = "analysis-verdict";
  facts.className = "analysis-facts";
  note.className = "analysis-note";

  if (analysis.badge) {
    const badge = document.createElement("span");
    const sentence = document.createElement("span");
    badge.className = "pace-badge";
    badge.dataset.tone = analysis.badge.tone;
    badge.textContent = analysis.badge.label;
    sentence.textContent = analysis.verdict;
    verdict.append(badge, sentence);
  } else {
    verdict.textContent = analysis.verdict;
  }

  addFact(facts, "Goal", analysis.goalLabel);
  addFact(facts, "Result", analysis.resultLabel);
  addFact(facts, "Target pace", analysis.targetPace);
  addFact(facts, "Your pace", analysis.actualPace);
  note.textContent = analysis.gap;

  body.append(verdict, facts, createChart(analysis), createLegend());
  if (analysis.gap) body.append(note);
  disclosure.append(summary, body);
  return disclosure;
}
