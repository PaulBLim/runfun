from pathlib import Path

from bson import json_util
from pymongo import ReplaceOne

from database import runs

SEED_PATH = Path(__file__).with_name("seed_runs.json")


def main() -> None:
    documents = json_util.loads(SEED_PATH.read_text())
    result = runs.bulk_write(
        [
            ReplaceOne({"_id": document["_id"]}, document, upsert=True)
            for document in documents
        ]
    )
    print(
        f"Loaded {len(documents)} runs into {runs.database.name}.{runs.name} "
        f"({result.upserted_count} added, {result.matched_count} already present)."
    )


if __name__ == "__main__":
    main()
