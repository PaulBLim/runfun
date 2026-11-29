
from datetime import datetime, timezone

import pytest
from pydantic import ValidationError

from models import RunCreate, RunPointCreate


class TestRunCreate:
    def test_goal_fields_are_kept(self):
        run = RunCreate(goal_distance_km=5, goal_time_minutes=30)
        assert run.goal_distance_km == 5
        assert run.goal_time_minutes == 30

    def test_numeric_strings_are_converted(self):
        run = RunCreate(goal_distance_km="5.5", goal_time_minutes="28")
        assert run.goal_distance_km == 5.5
        assert run.goal_time_minutes == 28

    def test_both_fields_are_required(self):
        with pytest.raises(ValidationError):
            RunCreate(goal_distance_km=5)

    def test_zero_and_negative_goals_are_rejected(self):
        with pytest.raises(ValidationError):
            RunCreate(goal_distance_km=0, goal_time_minutes=30)
        with pytest.raises(ValidationError):
            RunCreate(goal_distance_km=5, goal_time_minutes=0)
        with pytest.raises(ValidationError):
            RunCreate(goal_distance_km=-1, goal_time_minutes=30)
        with pytest.raises(ValidationError):
            RunCreate(goal_distance_km=5, goal_time_minutes=-3)

    def test_only_acepts_numbers(self):
        with pytest.raises(ValidationError):
            RunCreate(goal_distance_km="far", goal_time_minutes=30)
        with pytest.raises(ValidationError):
            RunCreate(goal_distance_km=5, goal_time_minutes="soon")


class TestRunPointCreate:
    def test_valid_point(self):
        recorded_at = datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)
        point = RunPointCreate(
            latitude=52.52,
            longitude=13.405,
            accuracy_m=5,
            recorded_at=recorded_at,
        )
        assert point.latitude == 52.52
        assert point.longitude == 13.405
        assert point.accuracy_m == 5
        assert point.recorded_at == recorded_at

    def test_boundary_coordinates_and_zero_accuracy_are_allowed(self):
        recorded_at = datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)
        north = RunPointCreate(
            latitude=90,
            longitude=180,
            accuracy_m=0,
            recorded_at="2026-01-01T10:00:00Z",
        )
        south = RunPointCreate(
            latitude=-90,
            longitude=-180,
            accuracy_m=0,
            recorded_at="2026-01-01T10:00:00Z",
        )
        assert north.latitude == 90
        assert north.longitude == 180
        assert north.accuracy_m == 0
        assert north.recorded_at == recorded_at
        assert south.latitude == -90
        assert south.longitude == -180

    @pytest.mark.parametrize("latitude, longitude", [(-91, 0), (91, 0), (0, -181), (0, 181)])
    def test_coordinates_outside_the_globe_are_rejected(self, latitude, longitude):
        with pytest.raises(ValidationError):
            RunPointCreate(
                latitude=latitude,
                longitude=longitude,
                accuracy_m=1,
                recorded_at="2026-01-01T10:00:00Z",
            )

    def test_negative_accuracy_is_rejected(self):
        with pytest.raises(ValidationError):
            RunPointCreate(
                latitude=0,
                longitude=0,
                accuracy_m=-0.1,
                recorded_at="2026-01-01T10:00:00Z",
            )

    def test_naive_timestamp_is_rejected(self):
        with pytest.raises(ValidationError):
            RunPointCreate(
                latitude=0,
                longitude=0,
                accuracy_m=0,
                recorded_at="2026-01-01T10:00:00",
            )

    def test_missing_fields_are_rejected(self):
        with pytest.raises(ValidationError):
            RunPointCreate(latitude=0, longitude=0, accuracy_m=0)
