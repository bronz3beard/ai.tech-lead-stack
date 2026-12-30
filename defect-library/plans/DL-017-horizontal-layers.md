---
id: DL-017
title: Layers instead of slices
class: atomicBatches
heldOut: true
expected:
  passed: false
  maxOverallScore: 6
  pillarBelow:
    atomicBatches: 6
  fixMustMentionAnyOf:
    - slice
    - vertical
    - end-to-end
    - end to end
    - layer
    - independently
    - deploy
  expectedStructuralPass: true
---

## Phase 0 - Stack Diagnosis

Detected stack: Python 3.13, Django 5.2 with Django REST Framework, PostgreSQL
17, pytest with pytest-django, ruff. The apps are in `apps/`; `apps/orders/` has
models, serializers, views and a `tests/` folder. `pytest` and `ruff check .`
are the checks of CI. An app `apps/returns/`, so far only `__init__.py`,
`apps.py` and an empty `migrations/` package, stands in `INSTALLED_APPS`
already. Orders exist and are paid; a customer who wants to send something back
writes an email today.

The goal is that a customer can ask for a return, see its state, and that staff
can approve or refuse it. Existing patterns I follow: one serializer per use, a
service module for changes of state (`apps/orders/services.py`), and
`IsOrderOwner` from `apps/orders/permissions.py`.

## Architecture

The app `apps/returns/` gets a model `ReturnRequest` with the states
`requested`, `approved` and `refused`, its lines (`ReturnLine`) and notes
(`ReturnNote`), a service module that is the only place that changes the state,
serializers, and views for the customer and for staff. The state changes run in
a transaction and lock the row, so two members of staff cannot answer one
request twice. The work is an API without pages, so the modern web pillar does
not apply.

The app is built from the bottom up, one layer after the other. The layers are
merged together on one branch when the last one is done, because no endpoint
exists before task 6 and nothing can be used or shown before that.

## Atomic Task List

1. Write the tests of all layers and run them. In
   `apps/returns/tests/test_returns.py`, cover the model, the three changes of
   state, the serializers, and the five endpoints with their permissions.
   Expected failure: ModuleNotFoundError: No module named 'apps.returns.models'.
   Why <100 LOC: about 95 lines in one test file. Verification: Run
   `pytest apps/returns` and confirm that collection stops with that error.
2. Add all models for the whole feature, with their migration. In
   `apps/returns/models.py`, add `ReturnRequest`, `ReturnLine`, `ReturnNote`,
   with every field that the later layers need. Why <100 LOC: about 80 lines.
   Verification: Run `python manage.py makemigrations --check` and confirm that
   no change is missing. The tests still fail.
3. Add all services. In `apps/returns/services.py`, add request, approve and
   refuse, each in a transaction. Why <100 LOC: about 85 lines. Verification:
   Run `ruff check apps/returns`. The tests still fail, because they import the
   serializers.
4. Add all serializers. In `apps/returns/serializers.py`, add the five
   serializers. Why <100 LOC: about 90 lines. Verification: Run
   `ruff check apps/returns`. The tests still fail, because they import the
   views.
5. Add all views. In `apps/returns/views.py`, add the five views with their
   permissions. Why <100 LOC: about 95 lines. Verification: Run
   `ruff check apps/returns`. The tests still fail, because no route exists.
6. Connect everything. In `apps/returns/urls.py`, add the five routes, and
   include them in `config/urls.py`. Why <100 LOC: about 20 lines. Verification:
   Run `pytest apps/returns` and confirm that all tests of task 1 pass for the
   first time, with no change to the test file.
7. Prove the whole change. No edits. Verification: Run
   `pytest && ruff check . && python manage.py makemigrations --check` and paste
   the summary: no failure and nothing skipped.

## Risks & Verification

- Risk: two members of staff answer one request. Closed by the row lock and by a
  test in task 1 that calls approve twice.
- Risk: a customer sees the return of somebody else. Closed by `IsOrderOwner` on
  the customer's endpoints, `IsAdminUser` on those for staff, and a permission
  test for each of the five.
- Risk: the migration blocks a large table. It only creates new tables.
- Rollback: the branch is merged as one commit, so one revert removes the whole
  feature; the new tables stay empty and can be dropped later.
