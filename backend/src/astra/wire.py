"""Base class for every API model (request and response bodies)."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict


class WireModel(BaseModel):
    """Responses always serialize every field, defaults included (no route excludes unset or
    None fields), so the response schema marks them all required: generated clients then read
    ``title: string | null`` rather than an optional ``title?:`` that the API never omits.
    Request schemas are unaffected: a field with a default stays optional to send."""

    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
