import argparse
import json
from pathlib import Path

from . import api
from .models import Spec


def main():
    parser = argparse.ArgumentParser(prog="hardcode")
    commands = parser.add_subparsers(dest="command", required=True)
    run = commands.add_parser("run")
    run.add_argument("spec", type=Path)
    run.add_argument("--cad", choices=list(api.CAD_TOOLS), default="freecad")
    run.add_argument("--inventory", choices=["catalog", "odoo"], default="catalog")
    commands.add_parser("mcp")
    commands.add_parser("tools")
    commands.add_parser("inspect").add_argument("id")
    review = commands.add_parser("review")
    review.add_argument("id")
    review.add_argument("decision", choices=["accepted", "rejected"])
    review.add_argument("reason")
    args = parser.parse_args()
    if args.command == "mcp":
        return api.serve()
    if args.command == "run":
        result = api.design(
            Spec.model_validate_json(args.spec.read_text()), args.cad, args.inventory
        )
    elif args.command == "inspect":
        result = api.inspect_run(args.id)
    elif args.command == "review":
        result = api.review(args.id, args.decision, args.reason)
    else:
        result = api.capabilities()
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
