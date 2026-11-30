# Files navigation

Files is a tenant-scoped virtual filesystem over existing Project, folder and resource IDs.
See [ADR 0054](../decisions/0054-files-navigation.md) for authorization, paging and ownership
semantics, and the [completion report](../development/files-navigation-report.md) for executed checks.

The API is `GET /api/v1/files/browse`. Its query scopes are `all`, `projects`, `project`, `folder`
and `shared` (resources shared into a Project). `project` and `shared` require `project_id`;
`folder` also requires `folder_id`. A missing folder at Project scope means root children.
Search, Project/type filters and allowlisted sorting are global to the result set before paging.
The response contains typed entries, authorized breadcrumbs, current Project metadata,
`has_more`, `next_offset`, and `paging_limit_reached`. Limit is 1–100; offset is 0–10000.
Narrow filters or search when the paging bound is reached. Folder timestamps are unavailable in
the existing folder view contract and display as an em dash.

Studio's `workspace=files` URL selects Files. Its `files_` parameters preserve navigation and
editor state through reload and browser history. Project settings and membership remain in Projects.
Incoming tenant shares retain the existing acceptance and access workflow. Project references do
not transfer resource ownership or reveal inaccessible owner paths. The API remains authoritative
for every read and write, independently of the controls displayed in Studio.

No deployment or database migration is part of this release. Run the disposable browser/storage
acceptance using the commands in the completion report. The storage runner now accepts `--datasets`
and `--browser-spec` alongside `--browser`; standalone Studio tests copy public brand assets as
well as static build assets into the local standalone test directory.
