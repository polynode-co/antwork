# Antwork for Power Platform

A connector for Power Automate, Power Apps, Logic Apps and Copilot Studio, on top of
Antwork's public REST API (`https://antwork.io/api/v1`). Its publisher is Polynode
Technologies S.L.

| File | What it is |
|---|---|
| `apiDefinition.swagger.json` | Swagger 2.0 definition. **Generated**: run `node integrations/power-platform/build.mjs` after an API change (`--check` fails if stale). Response schemas come from `public/openapi.json`; operations and wording live in `build.mjs` |
| `apiProperties.json` | API key connection parameter, brand color, publisher, and the `setheader` policy that sends the key as `Authorization: Bearer <key>` |
| `icon.png` | 230 x 230, white ant on `#FF6D1F` (the same color as `iconBrandColor`) |
| `intro.md` | The public documentation page Microsoft publishes with the connector |

## Actions

Same set as the Make app, without the trigger (a Power Automate polling trigger needs the API to
answer 202 with a `Location` header when nothing changed, which `/v1/posts` doesn't do).

| Action | Endpoint | Scope |
|---|---|---|
| Create a draft post | `POST /posts` with `draft: true`, one account | `write` |
| Upload media from URL | `POST /media` with `url` | `media` |
| Schedule a post | `POST /posts/{id}/schedule` | `publish` |
| Publish a post now | `POST /posts/{id}/publish` | `publish` |
| Get a post | `GET /posts/{id}` | `read` |
| List posts | `GET /posts` | `read` |
| List workspaces, List social accounts | `GET /workspaces`, `GET /accounts` (also the dropdowns) | `read` |

## Certification steps (verified publisher)

Microsoft's guide: https://learn.microsoft.com/en-us/connectors/custom-connectors/certification-submission

1. **Environment.** Sign in at https://make.powerautomate.com with the Microsoft work account used for
   Partner Center and get the free Power Apps Developer Plan environment.
2. **Solution + connector.** Create a solution (for example "Antwork connector"), then create the
   connector inside it from these files. The Power Platform CLI does it in one command:
   ```
   pac auth create --environment <environment url>
   pac connector create --api-definition-file apiDefinition.swagger.json \
     --api-properties-file apiProperties.json --icon-file icon.png \
     --solution-unique-name <solution name>
   ```
3. **Test.** Create a connection with an Antwork API key (a test workspace, posting to the
   Telegram test channel) and build a test flow inside the same solution that uses every action.
   Microsoft asks for at least 10 successful calls per action and no schema errors in the connector's
   Test tab.
4. **Solution checker.** Run it on the solution and fix what it reports.
5. **Package.** Export the connector solution and the flow solution, combine them with the Package
   Deployer tool, and zip `intro.md` with the package.
6. **Validate.** Run Microsoft's `ConnectorPackageValidator.ps1` on the zip (PowerShell runs on macOS).
7. **Submit.** Upload the zip to an Azure storage blob, make a SAS URL valid for at least 15 days, and
   submit it in Partner Center. Microsoft open-sources the connector files in
   `microsoft/PowerPlatformConnectors` as part of certification.

After an API change: rerun `build.mjs`, bump `info.version`, and submit an update the same way.
