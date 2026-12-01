"""Deterministically bind the reviewed SDK surface to actual OpenAPI operations."""

import argparse
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("--check", action="store_true")
args = parser.parse_args()
schema = json.loads((ROOT / "apps/studio/lib/openapi.json").read_text())
# Explicit public capability selection; never expose security administration/internal operations.
manifest = {
    "ontologies": [
        ("list", "get", "/ontologies"),
        ("get", "get", "/ontologies/{ontology_id}"),
        ("objectTypes", "get", "/ontologies/{ontology_id}/object-types"),
        ("version", "get", "/ontologies/{ontology_id}/versions/{version}"),
    ],
    "objects": [
        ("query", "post", "/ontologies/{ontology_id}/objects/{type_id}/query"),
        ("aggregate", "post", "/ontologies/{ontology_id}/aggregate"),
        ("traverse", "post", "/ontologies/{ontology_id}/traverse"),
        ("get", "get", "/ontologies/{ontology_id}/objects/{type_id}"),
        ("create", "post", "/ontologies/{ontology_id}/objects/{type_id}"),
        ("update", "patch", "/ontologies/{ontology_id}/objects/{type_id}"),
        ("links", "get", "/ontologies/{ontology_id}/objects/{type_id}/links/{link_id}"),
    ],
    "actions": [
        ("preview", "post", "/ontologies/{ontology_id}/actions/{action_id}/preview"),
        ("execute", "post", "/ontologies/{ontology_id}/actions/{action_id}/execute"),
        ("history", "get", "/ontologies/{ontology_id}/actions/executions"),
        ("execution", "get", "/ontologies/{ontology_id}/actions/executions/{execution_id}"),
        ("audit", "get", "/ontologies/{ontology_id}/actions/executions/{execution_id}/audit"),
    ],
    "shares": [
        ("list", "get", "/shares"),
        ("targets", "get", "/shares/targets/{target}"),
        ("recipients", "get", "/shares/recipients"),
        ("recipientDirectory", "get", "/shares/recipient-directory"),
        ("cancelRecipientDirectory", "delete", "/shares/recipient-directory"),
        ("inviteDirectory", "post", "/shares/directory-invitations"),
        ("claimDirectory", "post", "/shares/{share_id}/claim"),
        ("invite", "post", "/shares"),
        ("accept", "post", "/shares/{share_id}/accept"),
        ("revoke", "delete", "/shares/{share_id}"),
    ],
    "projects": [
        ("get", "get", "/projects/{project_id}"),
        ("update", "patch", "/projects/{project_id}"),
        ("folders", "get", "/projects/{project_id}/folders"),
        ("createFolder", "post", "/projects/{project_id}/folders"),
        ("list", "get", "/projects"),
        ("resources", "get", "/projects/{project_id}/resources"),
    ],
    "datasets": [
        ("get", "get", "/datasets/{dataset_id}"),
        ("versions", "get", "/datasets/{dataset_id}/versions"),
        ("version", "get", "/datasets/{dataset_id}/versions/{version_id}"),
        ("schema", "get", "/datasets/{dataset_id}/versions/{version_id}/schema"),
        ("preview", "get", "/datasets/{dataset_id}/versions/{version_id}/preview"),
        ("lineage", "get", "/datasets/{dataset_id}/versions/{version_id}/lineage"),
        (
            "materializations",
            "get",
            "/datasets/{dataset_id}/versions/{version_id}/materializations",
        ),
    ],
    "execution": [
        ("get", "get", "/execution/jobs/{job_id}"),
        ("cancel", "post", "/execution/jobs/{job_id}/cancel"),
        ("retry", "post", "/execution/jobs/{job_id}/retry"),
    ],
    "mappings": [
        ("provenance", "get", "/materialization/runs/{run_id}/provenance"),
        (
            "objectSources",
            "get",
            "/ontologies/{ontology_id}/objects/{type_id}/{object_id}/materializations",
        ),
        ("linkSources", "get", "/ontologies/{ontology_id}/links/{link_type}/materializations"),
    ],
    "pipelines": [],
    "studio": [
        ("search", "get", "/studio/search"),
        ("searchOpen", "post", "/studio/search/open"),
        ("get", "get", "/studio/personalization"),
        ("save", "put", "/studio/personalization"),
        ("favorite", "put", "/studio/favorites"),
        ("reorder", "put", "/studio/favorites/order"),
        ("clearRecent", "delete", "/studio/recent"),
        ("open", "post", "/studio/open"),
    ],
}
manifest["applications"] = [
    ("create", "post", "/projects/{project_id}/applications"),
    ("get", "get", "/applications/{application_id}"),
    ("draft", "get", "/applications/{application_id}/draft"),
    ("saveDraft", "put", "/applications/{application_id}/draft"),
    ("validate", "post", "/applications/{application_id}/validate"),
    ("publish", "post", "/applications/{application_id}/versions"),
    ("versions", "get", "/applications/{application_id}/versions"),
    ("version", "get", "/applications/{application_id}/versions/{version_id}"),
    ("runtime", "get", "/applications/{application_id}/versions/{version_id}/runtime"),
    ("query", "post", "/applications/{application_id}/versions/{version_id}/query"),
    (
        "preview",
        "post",
        "/applications/{application_id}/versions/{version_id}/actions/{binding_id}/preview",
    ),
    (
        "execute",
        "post",
        "/applications/{application_id}/versions/{version_id}/actions/{binding_id}/execute",
    ),
]
for family, ident in [("pipelines", "pipeline_id"), ("mappings", "mapping_id")]:
    base = "/" + family + "/{" + ident + "}"
    manifest[family] += [
        ("get", "get", base),
        ("validate", "post", base + "/validate"),
        ("publish", "post", base + "/definitions"),
        ("definitions", "get", base + "/definitions"),
        ("definition", "get", base + "/definitions/{definition_id}"),
        ("start", "post", base + "/runs"),
        ("history", "get", base + "/runs"),
    ]
manifest["pipelines"] += [
    ("compileGraph", "post", "/pipelines/{pipeline_id}/graph/compile"),
    ("publishGraph", "post", "/pipelines/{pipeline_id}/graph/publish"),
    ("draft", "get", "/pipelines/{pipeline_id}/graph/draft"),
    ("saveDraft", "put", "/pipelines/{pipeline_id}/graph/draft"),
    ("graph", "get", "/pipelines/{pipeline_id}/definitions/{definition_id}/graph"),
    ("visualize", "post", "/pipelines/{pipeline_id}/definitions/{definition_id}/visualize"),
]
for family, ident, group in [
    ("functions", "function_id", "functions"),
    ("automations", "automation_id", "automations"),
    ("media-sets", "set_id", "mediaSets"),
]:
    base = "/" + family + "/{" + ident + "}"
    manifest[group] = [
        ("create", "post", "/projects/{project_id}/" + family),
        ("get", "get", base),
        ("validate", "post", base + "/validate"),
        ("publish", "post", base + "/definitions"),
        ("definitions", "get", base + "/definitions"),
        ("definition", "get", base + "/definitions/{definition_id}"),
    ]
    if family == "functions":
        manifest[group] += [
            ("invoke", "post", base + "/runs"),
            ("history", "get", base + "/runs"),
            ("result", "get", "/function-runs/{job_id}/result"),
            ("provenance", "get", "/function-runs/{job_id}/provenance"),
        ]
    elif family == "automations":
        manifest[group] += [
            ("activate", "put", base + "/activation"),
            ("schedule", "get", base + "/schedule"),
            ("trigger", "post", base + "/trigger"),
            ("history", "get", base + "/runs"),
        ]
    else:
        manifest[group] += [
            ("attach", "post", base + "/items"),
            ("items", "get", base + "/items"),
            ("item", "get", base + "/items/{item_id}"),
            ("lineage", "get", base + "/items/{item_id}/lineage"),
        ]
manifest["mappings"].append(("preview", "post", "/mappings/{mapping_id}/preview"))
manifest["observability"] = [
    ("traverse", "post", "/lineage/traverse"),
    ("impact", "post", "/lineage/impact"),
    ("index", "get", "/resources/{resource_id}/lineage/index"),
    ("reconcile", "post", "/resources/{resource_id}/lineage/reconcile"),
    ("columns", "get", "/pipelines/{pipeline_id}/definitions/{definition_id}/columns"),
    ("freshness", "get", "/datasets/{dataset_id}/freshness"),
    ("setFreshness", "put", "/datasets/{dataset_id}/freshness"),
    ("dependencyFreshness", "get", "/datasets/{dataset_id}/freshness/dependencies"),
    ("health", "get", "/resources/{resource_id}/health"),
    ("events", "get", "/resources/{resource_id}/events"),
    ("execution", "get", "/observability/executions/{job_id}"),
    ("dashboard", "get", "/observability/dashboard"),
]
read_posts = {
    ("observability", "traverse"),
    ("observability", "impact"),
    ("applications", "query"),
    ("objects", "query"),
    ("objects", "aggregate"),
    ("objects", "traverse"),
    ("actions", "preview"),
    ("pipelines", "validate"),
    ("pipelines", "compileGraph"),
    ("pipelines", "visualize"),
    ("mappings", "validate"),
    ("mappings", "preview"),
    ("functions", "validate"),
    ("automations", "validate"),
    ("mediaSets", "validate"),
}
lines = [
    "// Generated by scripts/generate_platform_sdk.py; do not edit.",
    'import type { operations } from "./schema.js";',
    'import type { Transport, RequestOptions } from "./transport.js";',
    """type Params<O> = O extends { parameters: infer P } ?
 (P extends { path: infer X } ? { path: X } : { path?: never }) &
 (P extends { query: infer Q } ? { query: Q } :
 P extends { query?: infer Q } ? { query?: Q } : { query?: never }) : never;
type Body<O> = O extends { requestBody: { content: { "application/json": infer B } } }
 ? { body: B } : { body?: never };
type Input<O> = Params<O> & Body<O>;
type Json<C> = C extends { content: { "application/json": infer J } } ? J : never;
type Output<O> = O extends { responses: infer R }
 ? Json<R[Extract<keyof R, 200 | 201 | 202>]> : never;""",
]
hooks = [
    "// Generated by scripts/generate_platform_sdk.py; do not edit.",
    'import type { EndpointInput, EndpointOutput } from "@foundry/sdk";',
    'import { useFoundryQuery, useFoundryMutation, type QueryOptions } from "./runtime.js";',
]
entries = []
for group, ops in manifest.items():
    for name, method, path in ops:
        full = "/api/v1" + path
        operation = schema["paths"][full][method]
        key = group + "." + name
        read = method == "get" or (group, name) in read_posts
        entries.append((group, name, key, method.upper(), full, operation["operationId"], read))
lines += (
    ["export interface EndpointInput {"]
    + [f'  "{k}": Input<operations["{op}"]>;' for _, _, k, _, _, op, _ in entries]
    + ["}", "export interface EndpointOutput {"]
    + [f'  "{k}": Output<operations["{op}"]>;' for _, _, k, _, _, op, _ in entries]
    + ["}"]
)
lines += ["export function endpoints(send: Transport) {", "return {"]
for group in manifest:
    lines += [group + ": {"]
    for g, name, key, method, path, _, read in entries:
        if group != g:
            continue
        lines += [
            f'{name}: (input: EndpointInput["{key}"], options?: RequestOptions): '
            f'Promise<EndpointOutput["{key}"]> => '
            f'send("{method}", "{path}", input, {str(read).lower()}, options),'
        ]
        hook = group[0].upper() + group[1:] + name[0].upper() + name[1:]
        if read:
            hooks += [
                f'export function use{hook}(input: EndpointInput["{key}"], '
                f'options?: QueryOptions) {{ return useFoundryQuery("{key}", input, '
                f"(c, signal) => c.{group}.{name}(input, {{signal}}), options); }}"
            ]
        else:
            hooks += [
                f'export function use{hook}() {{ return useFoundryMutation<EndpointInput["{key}"], '
                f'EndpointOutput["{key}"]>((c, input) => c.{group}.{name}(input)); }}'
            ]
    lines += ["},"]
lines += ["};", "}"]
# Run the installed formatter so generation checks compare final checked-in bytes.

for path, content in [
    ("packages/typescript-sdk/src/endpoints.ts", "\n".join(lines) + "\n"),
    ("packages/react-sdk/src/hooks.ts", "\n".join(hooks) + "\n"),
]:
    formatted = subprocess.run(
        [str(ROOT / "node_modules/.bin/prettier"), "--parser", "typescript"],
        input=content,
        text=True,
        capture_output=True,
        check=True,
    ).stdout
    target = ROOT / path
    if args.check:
        if not target.exists() or target.read_text() != formatted:
            raise SystemExit("Generated contract drift: " + path)
    else:
        target.write_text(formatted)
