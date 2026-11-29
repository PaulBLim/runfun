from datetime import timedelta
from typing import Optional

from distance import total_distance_km
from models import RunCreate

def pace(distance_km: float, time_minutes: float) -> Optional[float]:
    """Minutes required to cover 1 kilometer."""
    if distance_km <= 0 or time_minutes <= 0:
        return None
    return time_minutes / distance_km

def splits_plan(run: RunCreate) -> list[dict]:
    """Splits plan is a list of distances to cover in each split."""
    distance_splits = list(range(1, int(run.goal_distance_km) + 1))
    if not distance_splits or distance_splits[-1] != run.goal_distance_km:
        distance_splits.append(run.goal_distance_km)
    return [
        {
        "distance_km": distance_km,
        "time_elapsed_minutes": run.goal_time_minutes * distance_km / run.goal_distance_km,
        } for distance_km in distance_splits
    ]

def current_pace(points: list[dict], window: timedelta = timedelta(seconds=30)) -> Optional[float]:
    if len(points) < 2:
        return None

    end = points[-1]["recorded_at"]
    start_index = len(points) - 2
    for index in range(len(points) - 2, -1, -1):
        if end - points[index]["recorded_at"] > window:
            break
        start_index = index

    segment = points[start_index:]
    minutes = (end - segment[0]["recorded_at"]).total_seconds() / 60
    return pace(total_distance_km(segment), minutes)


def calculate_progress(goal_distance_km: float, goal_time_minutes: float, distance_km: float, time_elapsed_minutes: float) -> Optional[dict]:
    """Compare the distance covered so far with the goal pace.
    """
    if goal_distance_km <= 0 or goal_time_minutes <= 0 or distance_km < 0 or time_elapsed_minutes < 0:
        return None

    expected_minutes = goal_time_minutes * distance_km / goal_distance_km
    minutes_behind = time_elapsed_minutes - expected_minutes
    remaining_km = goal_distance_km - distance_km
    remaining_time = goal_time_minutes - time_elapsed_minutes

    if remaining_km <= 0:
        status = "goal_reached" if remaining_time >= 0 else "goal_missed"
    elif remaining_time <= 0:
        status = "goal_missed"
    elif abs(minutes_behind) <= 0.01:
        minutes_behind = 0.0
        status = "on_plan"
    elif minutes_behind > 0:
        status = "behind"
    else:
        status = "ahead"

    return {
        "average_pace_min_per_km": pace(distance_km, time_elapsed_minutes),
        "minutes_behind": minutes_behind,
        "required_pace_min_per_km": pace(remaining_km, remaining_time),
        "status": status,
        "remaining_distance_km": remaining_km,
        "remaining_time_minutes": remaining_time,
    }