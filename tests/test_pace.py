from datetime import datetime, timedelta, timezone

import pytest

from distance import total_distance_km
from models import RunCreate
from pace import calculate_progress, current_pace, pace, splits_plan


class TestPace:
    def test_minutes_per_kilometer(self):
        assert pace(10, 50) == 5

    def test_fractional_pace(self):
        assert pace(5, 28) == pytest.approx(5.6)

    @pytest.mark.parametrize("distance_km,time_minutes", [
        (0, 10),
        (-1, 10),
        (10, 0),
        (10, -2),
    ])
    def test_non_positive_inputs_have_no_pace(self, distance_km, time_minutes):
        assert pace(distance_km, time_minutes) is None


class TestSplitsPlan:
    def test_splits_plan_returns_the_correct_splits(self):
        splits = splits_plan(RunCreate(goal_distance_km=3.5, goal_time_minutes=35))
        assert splits == [
            {"distance_km": 1, "time_elapsed_minutes": 10},
            {"distance_km": 2, "time_elapsed_minutes": 20},
            {"distance_km": 3, "time_elapsed_minutes": 30},
            {"distance_km": 3.5, "time_elapsed_minutes": 35},
        ]


    def test_distance_under_one_kilometer_is_a_single_split(self):
        splits = splits_plan(RunCreate(goal_distance_km=0.4, goal_time_minutes=8))
        assert splits == [{"distance_km": 0.4, "time_elapsed_minutes": 8}]


def _point(minute, latitude):
    return {
        "latitude": latitude,
        "longitude": 0,
        "recorded_at": datetime(2026, 1, 1, 10, minute, tzinfo=timezone.utc),
    }


class TestCurrentPace:
    def test_one_point_has_no_current_pace(self):
        assert current_pace([_point(0, 0)]) is None

    def test_uses_only_the_latest_movement(self):
        points = [_point(0, 0), _point(1, 0.001)]
        points.append({
            "latitude": 0.003,
            "longitude": 0,
            "recorded_at": points[1]["recorded_at"] + timedelta(seconds=20),
        })
        recent = current_pace(points)
        latest_segment = pace(total_distance_km(points[1:]), 20 / 60)
        whole_run = pace(total_distance_km(points), 80 / 60)

        assert recent == pytest.approx(latest_segment)
        assert recent < whole_run

    def test_no_current_pace_for_no_movement(self):
        assert current_pace([_point(0, 0), _point(1, 0)]) is None


class TestCalculateProgress:
    def test_runner_ahead_of_plan(self):
        progress = calculate_progress(10, 50, 4, 10)
        assert progress["average_pace_min_per_km"] == 2.5
        assert progress["minutes_behind"] == -10
        assert progress["required_pace_min_per_km"] == pytest.approx(40 / 6)
        assert progress["status"] == "ahead"
        assert progress["remaining_distance_km"] == 6
        assert progress["remaining_time_minutes"] == 40

    def test_runner_on_plan(self):
        progress = calculate_progress(10, 50, 4, 20)
        assert progress["status"] == "on_plan"
        assert progress["minutes_behind"] == 0
        assert progress["average_pace_min_per_km"] == 5

    def test_runner_behind_plan(self):
        progress = calculate_progress(10, 50, 4, 30)
        assert progress["status"] == "behind"
        assert progress["minutes_behind"] == 10
        assert progress["remaining_distance_km"] == 6
        assert progress["remaining_time_minutes"] == 20

    def test_goal_reached_with_time_to_spare(self):
        progress = calculate_progress(10, 50, 10, 40)
        assert progress["status"] == "goal_reached"
        assert progress["remaining_distance_km"] == 0
        assert progress["remaining_time_minutes"] == 10
        assert progress["required_pace_min_per_km"] is None

    def test_goal_missed_after_the_distance_is_covered_late(self):
        progress = calculate_progress(10, 50, 10, 60)
        assert progress["status"] == "goal_missed"
        assert progress["remaining_time_minutes"] == -10

    def test_goal_missed_when_time_runs_out_first(self):
        progress = calculate_progress(10, 50, 4, 50)
        assert progress["status"] == "goal_missed"
        assert progress["remaining_distance_km"] == 6
        assert progress["required_pace_min_per_km"] is None

    @pytest.mark.parametrize("goal_distance,goal_time,distance,elapsed", [
        (0, 30, 1, 5),
        (-1, 30, 1, 5),
        (5, 0, 1, 5),
        (5, -1, 1, 5),
        (5, 30, -0.1, 5),
        (5, 30, 1, -1),
    ])
    def test_invalid_inputs_have_no_progress(self, goal_distance, goal_time, distance, elapsed):
        assert calculate_progress(goal_distance, goal_time, distance, elapsed) is None
