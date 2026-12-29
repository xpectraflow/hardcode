"""Validate the generated wire format. Semantic checks run in the coordinator."""

import json
import sys

from jsonschema import Draft202012Validator

if __name__ == "__main__":
    request = json.loads(sys.stdin.buffer.read())
    Draft202012Validator(request["schema"]).validate(request["data"])
    print(json.dumps(request["data"], allow_nan=False))
