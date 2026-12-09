"""
Repositories = the "data access layer".

Routes never talk to SQLite or DynamoDB directly. They call methods like
repo.get_poster(id). Two implementations share the same method names:

    SqliteRepo  - local development and tests (a single file, zero setup)
    DynamoRepo  - AWS (serverless, scales to zero cost when idle)

This is the "Repository pattern". Swapping databases = changing one setting.
"""
from ..config import settings


def make_repo():
    if settings.storage_backend == "aws":
        from .dynamo_repo import DynamoRepo
        return DynamoRepo(settings)
    from .sqlite_repo import SqliteRepo
    return SqliteRepo(settings.data_dir)
