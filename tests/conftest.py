

import os
from unittest.mock import MagicMock

os.environ["MONGO_URI"] = "mongodb://localhost:27017"

import pymongo

pymongo.MongoClient = MagicMock(name="MongoClient")

import pytest
from fastapi.testclient import TestClient

import main


@pytest.fixture
def client():
    """A test client talking to the API. Repository calls are mocked per test."""
    with TestClient(main.app) as test_client:
        yield test_client
