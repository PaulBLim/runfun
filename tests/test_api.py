from datetime import datetime, timezone
from unittest.mock import Mock

import pytest
from bson import ObjectId

from fastapi import status

import main
import repository
from models import RunPointCreate

POINT = {
    "latitude": 52.52,
    "longitude": 13.405,
    "accuracy_m": 5,
    "recorded_at": "2026-01-01T10:06:00Z",
}


class TestPostRun:
    def test_create_returns_201_the_run_and_its_splits(self, client, monkeypatch):
        started_at = datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)
        stored = {
            "id": "run-1",
            "goal_distance_km": 5.0,
            "goal_time_minutes": 30.0,
            "started_at": started_at,
            "points": [],
        }
        create_run = Mock(return_value=stored)
        monkeypatch.setattr(main, "create_run", create_run)

        response = client.post("/runs", json={"goal_distance_km": 5, "goal_time_minutes": 30})

        assert response.status_code == status.HTTP_201_CREATED
        assert response.json() == {
            **stored,
            "started_at": "2026-01-01T10:00:00+00:00",
            "splits": [
                {"distance_km": 1, "time_elapsed_minutes": 6.0},
                {"distance_km": 2, "time_elapsed_minutes": 12.0},
                {"distance_km": 3, "time_elapsed_minutes": 18.0},
                {"distance_km": 4, "time_elapsed_minutes": 24.0},
                {"distance_km": 5, "time_elapsed_minutes": 30.0},
            ],
        }

    def test_invalid_goal_returns_422_and_stores_nothing(self, client, monkeypatch):
        create_run = Mock()
        monkeypatch.setattr(main, "create_run", create_run)

        response = client.post("/runs", json={"goal_distance_km": 0, "goal_time_minutes": 30})

        assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
        create_run.assert_not_called()

    def test_invalid_body_returns_422(self, client, monkeypatch):
        create_run = Mock()
        monkeypatch.setattr(main, "create_run", create_run)

        response = client.post("/runs", json="invalid")

        assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
        create_run.assert_not_called()


class TestGetRuns:
    def test_lists_runs_from_the_repository(self, client, monkeypatch):
        runs = [{"id": "run-1", "goal_distance_km": 5, "points": []}]
        monkeypatch.setattr(main, "list_runs", lambda: runs)

        response = client.get("/runs")

        assert response.status_code == status.HTTP_200_OK
        assert response.json() == runs

    def test_get_run_by_id(self, client, monkeypatch):
        run = {"id": "run-1", "goal_distance_km": 5, "points": []}
        monkeypatch.setattr(main, "get_run", lambda run_id: run if run_id == "run-1" else None)

        response = client.get("/runs/run-1")

        assert response.status_code == status.HTTP_200_OK
        assert response.json() == run

    def test_unknown_id_returns_404(self, client, monkeypatch):
        monkeypatch.setattr(main, "get_run", lambda run_id: None)

        response = client.get("/runs/missing")

        assert response.status_code == status.HTTP_404_NOT_FOUND
        assert response.json()["detail"] == "Run not found"


class TestPostRunPoint:
    def test_records_a_point_and_reports_progress(self, client, monkeypatch):
        started_at = datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)
        recorded_at = datetime(2026, 1, 1, 10, 6, tzinfo=timezone.utc)
        stored = {
            "goal_distance_km": 5,
            "goal_time_minutes": 30,
            "started_at": started_at,
            "points": [{
                "latitude": 52.52,
                "longitude": 13.405,
                "accuracy_m": 5,
                "recorded_at": recorded_at,
            }],
        }
        add_run_point = Mock(return_value=stored)
        monkeypatch.setattr(main, "add_run_point", add_run_point)

        response = client.post("/runs/run-1/points", json=POINT)

        assert response.status_code == status.HTTP_201_CREATED
        body = response.json()
        assert body["latitude"] == 52.52
        assert body["longitude"] == 13.405
        assert body["distance_km"] == 0
        assert body["elapsed_time_minutes"] == 6
        assert body["progress"]["status"] == "behind"
        assert body["progress"]["average_pace_min_per_km"] is None
        assert body["progress"]["minutes_behind"] == 6
        assert body["progress"]["remaining_distance_km"] == 5
        assert body["progress"]["remaining_time_minutes"] == 24
        assert body["progress"]["required_pace_min_per_km"] == 4.8
        add_run_point.assert_called_once()
        assert add_run_point.call_args.args[0] == "run-1"
        assert add_run_point.call_args.args[1] == RunPointCreate(**POINT)

    def test_elapsed_time_uses_the_latest_point(self, client, monkeypatch):
        started_at = datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)
        stored = {
            "goal_distance_km": 5,
            "goal_time_minutes": 30,
            "started_at": started_at,
            "points": [
                {
                    "latitude": 0,
                    "longitude": 0,
                    "accuracy_m": 5,
                    "recorded_at": datetime(2026, 1, 1, 10, 12, tzinfo=timezone.utc),
                },
                {
                    "latitude": 0,
                    "longitude": 0,
                    "accuracy_m": 5,
                    "recorded_at": datetime(2026, 1, 1, 10, 3, tzinfo=timezone.utc),
                },
            ],
        }
        monkeypatch.setattr(main, "add_run_point", lambda run_id, point: stored)

        response = client.post("/runs/run-1/points", json=POINT)

        assert response.status_code == status.HTTP_201_CREATED
        assert response.json()["elapsed_time_minutes"] == 12

    def test_finished_run_returns_409(self, client, monkeypatch):
        monkeypatch.setattr(main, "add_run_point", lambda run_id, point: None)
        monkeypatch.setattr(main, "get_run", lambda run_id: {"id": run_id, "finished_at": "done"})

        response = client.post("/runs/run-1/points", json=POINT)

        assert response.status_code == status.HTTP_409_CONFLICT
        assert response.json()["detail"] == "Run is already finished"

    def test_unknown_run_returns_404(self, client, monkeypatch):
        monkeypatch.setattr(main, "add_run_point", lambda run_id, point: None)
        monkeypatch.setattr(main, "get_run", lambda run_id: None)

        response = client.post("/runs/missing/points", json=POINT)

        assert response.status_code == status.HTTP_404_NOT_FOUND
        assert response.json()["detail"] == "Run not found"

    def test_invalid_point_returns_422(self, client, monkeypatch):
        add_run_point = Mock()
        monkeypatch.setattr(main, "add_run_point", add_run_point)

        response = client.post("/runs/run-1/points", json={
            "latitude": 120,
            "longitude": 0,
            "accuracy_m": 5,
            "recorded_at": "2026-01-01T10:00:00Z",
        })

        assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
        add_run_point.assert_not_called()


class TestDeleteFinishedRun:
    def test_deletes_a_finished_run(self, client, monkeypatch):
        run_id = ObjectId()
        collection = Mock()
        collection.delete_one.return_value = Mock(deleted_count=1)
        monkeypatch.setattr(repository, "runs", collection)

        response = client.delete(f"/runs/{run_id}")

        assert response.status_code == status.HTTP_204_NO_CONTENT

    def test_unfinished_run_returns_409(self, client, monkeypatch):
        run_id = ObjectId()
        collection = Mock()
        collection.delete_one.return_value = Mock(deleted_count=0)
        collection.find_one.return_value = {"_id": run_id}
        monkeypatch.setattr(repository, "runs", collection)

        response = client.delete(f"/runs/{run_id}")

        assert response.status_code == status.HTTP_409_CONFLICT
        assert response.json()["detail"] == "Run is not finished"

    def test_unknown_run_returns_404(self, client, monkeypatch):
        run_id = ObjectId()
        collection = Mock()
        collection.delete_one.return_value = Mock(deleted_count=0)
        collection.find_one.return_value = None
        monkeypatch.setattr(repository, "runs", collection)

        response = client.delete(f"/runs/{run_id}")

        assert response.status_code == status.HTTP_404_NOT_FOUND
        assert response.json()["detail"] == "Run not found"

    def test_invalid_id_returns_404_without_deleting(self, client, monkeypatch):
        collection = Mock()
        monkeypatch.setattr(repository, "runs", collection)

        response = client.delete("/runs/not-an-id")

        assert response.status_code == status.HTTP_404_NOT_FOUND
        assert response.json()["detail"] == "Run not found"

class TestFinishRun:
    def test_finish_returns_the_summary(self, client, monkeypatch):
        started_at = datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)
        finished_at = datetime(2026, 1, 1, 10, 30, tzinfo=timezone.utc)

        def finish_run(run_id):
            return {
                "started_at": started_at,
                "finished_at": finished_at,
                "points": [
                    {"latitude": 0, "longitude": 0, "recorded_at": started_at},
                    {"latitude": 0, "longitude": 1, "recorded_at": finished_at},
                ],
            }

        monkeypatch.setattr(main, "finish_run", finish_run)

        response = client.post("/runs/run-1/finish")

        assert response.status_code == status.HTTP_200_OK
        body = response.json()
        assert body["id"] == "run-1"
        assert body["finished_at"] == "2026-01-01T10:30:00+00:00"
        assert body["distance_km"] > 100
        assert body["elapsed_time_minutes"] == 30
        assert body["average_pace_minutes_per_km"] == body["elapsed_time_minutes"] / body["distance_km"]

    def test_unknown_run_returns_404(self, client, monkeypatch):
        monkeypatch.setattr(main, "finish_run", lambda run_id: None)

        response = client.post("/runs/missing/finish")

        assert response.status_code == status.HTTP_404_NOT_FOUND
        assert response.json()["detail"] == "Run not found"


class TestPacePlan:
    def test_preview_returns_the_splits(self, client):
        response = client.post("/pace/plan", json={"goal_distance_km": 3, "goal_time_minutes": 30})

        assert response.status_code == status.HTTP_200_OK
        assert response.json() == {
            "splits": [
                {"distance_km": 1, "time_elapsed_minutes": 10.0},
                {"distance_km": 2, "time_elapsed_minutes": 20.0},
                {"distance_km": 3, "time_elapsed_minutes": 30.0},
            ]
        }

    def test_invalid_goal_returns_422(self, client):
        response = client.post("/pace/plan", json={"goal_distance_km": -1, "goal_time_minutes": 30})

        assert response.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT
