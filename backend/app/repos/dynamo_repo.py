"""
dynamo_repo.py - Same methods as SqliteRepo, backed by Amazon DynamoDB.

Tables (created by Terraform in infra/terraform/dynamodb.tf):
  users    PK id           GSI "email-index"      (email)
  posters  PK id           GSI "owner-index"      (ownerId, updatedAt)
                           GSI "visibility-index" (visibility, updatedAt)
  likes    PK userId, SK posterId

DynamoDB is a key-value database: you design tables around the queries you
need ("posters by owner", "public posters") instead of joining tables.
"""
from decimal import Decimal

import boto3
from boto3.dynamodb.conditions import Key


def _plain(item):
    """DynamoDB returns numbers as Decimal; turn them back into int/float."""
    if isinstance(item, list):
        return [_plain(x) for x in item]
    if isinstance(item, dict):
        return {k: _plain(v) for k, v in item.items()}
    if isinstance(item, Decimal):
        return int(item) if item % 1 == 0 else float(item)
    return item


class DynamoRepo:
    def __init__(self, settings):
        db = boto3.resource("dynamodb", region_name=settings.aws_region)
        self.users = db.Table(settings.users_table)
        self.posters = db.Table(settings.posters_table)
        self.likes = db.Table(settings.likes_table)

    # ---------- users ----------
    def create_user(self, user: dict) -> None:
        # The condition stops two sign-ups from overwriting the same id.
        self.users.put_item(Item=user, ConditionExpression="attribute_not_exists(id)")

    def get_user(self, user_id: str) -> dict | None:
        return _plain(self.users.get_item(Key={"id": user_id}).get("Item"))

    def get_user_by_email(self, email: str) -> dict | None:
        res = self.users.query(IndexName="email-index", KeyConditionExpression=Key("email").eq(email), Limit=1)
        items = res.get("Items", [])
        return _plain(items[0]) if items else None

    # ---------- posters ----------
    def put_poster(self, meta: dict) -> None:
        self.posters.put_item(Item=meta)

    def get_poster(self, poster_id: str) -> dict | None:
        return _plain(self.posters.get_item(Key={"id": poster_id}).get("Item"))

    def delete_poster(self, poster_id: str) -> None:
        self.posters.delete_item(Key={"id": poster_id})

    def _query_all(self, **kwargs) -> list[dict]:
        items, start = [], None
        while True:
            if start:
                kwargs["ExclusiveStartKey"] = start
            res = self.posters.query(**kwargs)
            items += res.get("Items", [])
            start = res.get("LastEvaluatedKey")
            if not start:
                return _plain(items)

    def list_posters_by_owner(self, owner_id: str) -> list[dict]:
        return self._query_all(IndexName="owner-index", KeyConditionExpression=Key("ownerId").eq(owner_id), ScanIndexForward=False)

    def list_public_posters(self) -> list[dict]:
        return self._query_all(IndexName="visibility-index", KeyConditionExpression=Key("visibility").eq("public"))

    # ---------- likes ----------
    def set_like(self, user_id: str, poster_id: str, liked: bool) -> bool:
        from botocore.exceptions import ClientError
        try:
            if liked:
                self.likes.put_item(Item={"userId": user_id, "posterId": poster_id},
                                    ConditionExpression="attribute_not_exists(userId)")
            else:
                self.likes.delete_item(Key={"userId": user_id, "posterId": poster_id},
                                       ConditionExpression="attribute_exists(userId)")
            return True
        except ClientError as e:
            if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return False
            raise

    def has_like(self, user_id: str, poster_id: str) -> bool:
        return "Item" in self.likes.get_item(Key={"userId": user_id, "posterId": poster_id})

    def liked_ids(self, user_id: str) -> set[str]:
        res = self.likes.query(KeyConditionExpression=Key("userId").eq(user_id))
        return {i["posterId"] for i in res.get("Items", [])}

    def add_likes(self, poster_id: str, delta: int) -> int:
        # ADD is atomic in DynamoDB: no lost updates when many people like at once.
        res = self.posters.update_item(
            Key={"id": poster_id}, UpdateExpression="ADD likes :d",
            ExpressionAttributeValues={":d": delta}, ReturnValues="UPDATED_NEW",
        )
        return int(res["Attributes"]["likes"])
