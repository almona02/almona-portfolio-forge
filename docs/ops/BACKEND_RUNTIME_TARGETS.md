# Backend runtime targets (FP-029 W0-B)

Authoritative process entry points for Fabricator Pro’s Python backend. Descriptors
must agree; do not start a second app module in production without updating this
document and the Wave 0 release gate.

## FastAPI

| Target | Module path | Used by |
|---|---|---|
| **Canonical** | `apis.main:app` | [`python_backend/railway.json`](../../python_backend/railway.json), [`Dockerfile.realistic`](../../python_backend/Dockerfile.realistic), [`Dockerfile.prod`](../../python_backend/Dockerfile.prod), [`Dockerfile`](../../python_backend/Dockerfile), [`Procfile`](../../python_backend/Procfile) |
| Local prestige (dev only) | `api.prestige_endpoints:app` | Standalone YDT chat/G-code; not the default local recipe and not a production deploy target |
| v2 mount | `apis.v2.app` | Included by `apis.main`; never start alone in production |

Start command (production):

```bash
uvicorn apis.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1
```

## Celery

| Target | Module path | Used by |
|---|---|---|
| **Canonical** | `core.celery_app` | `apis.main` import, docker-compose (`mlflow` / `pilot` / `gpu`), `Procfile` worker, setup scripts |
| Legacy root | `celery_app` (repo-root `python_backend/celery_app.py`) | Older task modules (`tasks.quote_tasks`, …); still copied into `Dockerfile.realistic` for import compatibility |

Worker command (production):

```bash
celery -A core.celery_app worker --loglevel=info
```

Task modules that still `from celery_app import celery_app` must continue to resolve
via the copied root module until a dedicated Celery consolidation wave migrates
them to `core.celery_app`. Do not delete `python_backend/celery_app.py` until that
migration lands.

## Health

Production health path: `/health` (see `railway.json` `healthcheckPath`).
