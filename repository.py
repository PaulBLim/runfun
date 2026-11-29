from datetime import datetime, timezone
from typing import Optional

from pymongo import ReturnDocument
from database import runs
from models import RunCreate, RunPointCreate
from bson import ObjectId
from bson.errors import InvalidId

def create_run(run: RunCreate) -> dict:
    document = {
        "goal_distance_km": run.goal_distance_km,
        "goal_time_minutes": run.goal_time_minutes,
        "started_at": datetime.now(timezone.utc),
        "finished_at": None,
        "points": [],
    }

    result = runs.insert_one(document)

    return {
        "id": str(result.inserted_id),
        "goal_distance_km": document["goal_distance_km"],
        "goal_time_minutes": document["goal_time_minutes"],
        "started_at": document["started_at"],
        "points": document["points"],
    }

def list_runs() -> list[dict]:
    documents = runs.find()
    return [
        {
            "id": str(document["_id"]),
            "goal_distance_km": document["goal_distance_km"],
            "goal_time_minutes": document["goal_time_minutes"],
            "started_at": document["started_at"],
            "finished_at": document["finished_at"],
            "points": document["points"],
        }
        for document in documents
    ]

def list_finished_runs() -> list[dict]:
    documents = (
        runs.find({"finished_at": {"$ne": None}}, {"finished_at": 1})
        .sort("finished_at", -1)
        .limit(25)
    )
    return [
        {"id": str(document["_id"]), "finished_at": document["finished_at"]}
        for document in documents
    ]


def get_run(run_id: str) -> Optional[dict]:
    try:
        mongo_id = ObjectId(run_id)
    except InvalidId:
        return None

    document = runs.find_one({"_id": mongo_id})
    if document is None:
        return None
    goal_distance_km = document.get("goal_distance_km")
    goal_time_minutes = document.get("goal_time_minutes")

    return {
        "id": str(document["_id"]),
        "goal_distance_km": goal_distance_km,
        "goal_time_minutes": goal_time_minutes,
        "started_at": document["started_at"],
        "finished_at": document["finished_at"],
        "points": document["points"],
    }

def add_run_point(run_id: str, point: RunPointCreate) -> Optional[dict]:
    try:
        mongo_id = ObjectId(run_id)
    except InvalidId:
        return False

    result = runs.find_one_and_update({"_id": mongo_id, "finished_at": None}, {"$push": {"points": point.model_dump()}},
    return_document=ReturnDocument.AFTER )
    return result

def delete_finished_run(run_id: str) -> Optional[bool]:
    try:
        mongo_id = ObjectId(run_id)
    except InvalidId:
        return None

    result = runs.delete_one({"_id": mongo_id, "finished_at": {"$ne": None}})
    if result.deleted_count == 1:
        return True

    if runs.find_one({"_id": mongo_id}, {"_id": 1}) is None:
        return None
    return False


def finish_run(run_id: str) -> Optional[dict]:
    try:
        mongo_id = ObjectId(run_id)
    except InvalidId:
        return None

    run = runs.find_one_and_update(
        {"_id": mongo_id, "finished_at": None},
        {"$set": {"finished_at": datetime.now(timezone.utc)}},
        return_document=ReturnDocument.AFTER,
    )
    if run is not None:
        return run

    return runs.find_one({"_id": mongo_id})