"""
Runs the DynamoDB repository against moto (a fake AWS running in memory),
so we can test AWS code without an AWS account or internet.
"""
import os

import boto3
import pytest

moto = pytest.importorskip("moto")


@pytest.fixture
def repo(monkeypatch):
    for k, v in {"AWS_ACCESS_KEY_ID": "test", "AWS_SECRET_ACCESS_KEY": "test", "AWS_DEFAULT_REGION": "us-east-1"}.items():
        monkeypatch.setenv(k, v)
    with moto.mock_aws():
        db = boto3.client("dynamodb", region_name="us-east-1")
        pay = {"BillingMode": "PAY_PER_REQUEST"}
        db.create_table(TableName="users", KeySchema=[{"AttributeName": "id", "KeyType": "HASH"}],
                        AttributeDefinitions=[{"AttributeName": "id", "AttributeType": "S"}, {"AttributeName": "email", "AttributeType": "S"}],
                        GlobalSecondaryIndexes=[{"IndexName": "email-index", "KeySchema": [{"AttributeName": "email", "KeyType": "HASH"}], "Projection": {"ProjectionType": "ALL"}}], **pay)
        db.create_table(TableName="posters", KeySchema=[{"AttributeName": "id", "KeyType": "HASH"}],
                        AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in ("id", "ownerId", "visibility", "updatedAt")],
                        GlobalSecondaryIndexes=[
                            {"IndexName": "owner-index", "KeySchema": [{"AttributeName": "ownerId", "KeyType": "HASH"}, {"AttributeName": "updatedAt", "KeyType": "RANGE"}], "Projection": {"ProjectionType": "ALL"}},
                            {"IndexName": "visibility-index", "KeySchema": [{"AttributeName": "visibility", "KeyType": "HASH"}, {"AttributeName": "updatedAt", "KeyType": "RANGE"}], "Projection": {"ProjectionType": "ALL"}},
                        ], **pay)
        db.create_table(TableName="likes", KeySchema=[{"AttributeName": "userId", "KeyType": "HASH"}, {"AttributeName": "posterId", "KeyType": "RANGE"}],
                        AttributeDefinitions=[{"AttributeName": "userId", "AttributeType": "S"}, {"AttributeName": "posterId", "AttributeType": "S"}], **pay)
        from app.config import Settings
        from app.repos.dynamo_repo import DynamoRepo
        s = Settings()
        s.users_table, s.posters_table, s.likes_table = "users", "posters", "likes"
        yield DynamoRepo(s)


def test_dynamo_users_posters_likes(repo):
    repo.create_user({"id": "u1", "name": "Ada", "email": "ada@x.io", "passwordHash": "h", "createdAt": "2026"})
    assert repo.get_user_by_email("ada@x.io")["id"] == "u1"
    assert repo.get_user_by_email("nobody@x.io") is None

    base = {"ownerId": "u1", "ownerName": "Ada", "title": "T", "tags": [], "likes": 0, "createdAt": "2026"}
    repo.put_poster({**base, "id": "p1", "visibility": "public", "updatedAt": "2026-01-01"})
    repo.put_poster({**base, "id": "p2", "visibility": "private", "updatedAt": "2026-01-02"})
    assert [p["id"] for p in repo.list_posters_by_owner("u1")] == ["p2", "p1"]  # newest first
    assert [p["id"] for p in repo.list_public_posters()] == ["p1"]

    assert repo.set_like("u1", "p1", True) is True
    assert repo.set_like("u1", "p1", True) is False  # already liked
    assert repo.add_likes("p1", 1) == 1
    assert repo.liked_ids("u1") == {"p1"} and repo.has_like("u1", "p1")
    assert repo.set_like("u1", "p1", False) is True
    assert isinstance(repo.get_poster("p1")["likes"], int)
