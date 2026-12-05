# WebMCP authoring

WebMCP lets an agent use LocalStudio's real editor commands while you watch the same canvas. The editor exposes 17 narrowly scoped tools with JSON schemas, bounded results, and visible state changes. The showcase at `/editor/webmcp/` provides an editable card for every tool except `generate_deck_detailed_description`, which agents call directly.

This is an **authoring** integration. Public presentations can contain slide descriptions, transcripts, and authorized recording audio, but the public viewer does not currently register attendee WebMCP tools.

## Requirements

- Use a browser or in-app browser with WebMCP support. In Chrome builds that expose the experimental API, enable the WebMCP testing flag and relaunch.
- Run LocalStudio with `npm run dev`, then open `http://localhost:5184/editor/webmcp/` for local testing.
- Allow the embedded same-origin editor to finish loading before selecting **Discover tools**.
- For native agent discovery, open `http://localhost:5184/editor/` directly. The editor registers its tools on every route unless `?webmcp=0` is set. The showcase page can also discover the tools its same-origin editor iframe registers, but agents should work against the editor itself.
- Chrome 155 and later require `executeTool(tool, inputObject)` to receive a plain object. The deprecated JSON-string form fails with `invalid input object: value is not an object`.
- Translation, description generation, image generation, and model preparation may require browser AI support, WebGPU, model downloads, and several gigabytes of browser storage.
- Unsplash and GIPHY search require their respective keys in **Settings > Media integrations**.

## The 17 tools

All inputs are JSON objects. Unknown fields and invalid types are rejected before execution.

| Tool                                 | Input summary                                                | Result or effect                                                           |
| ------------------------------------ | ------------------------------------------------------------ | -------------------------------------------------------------------------- |
| `create_presentation`                | Optional `name`, `width`, `height`                           | Replaces the editor with a blank presentation.                             |
| `get_presentation_state`             | `detail` (`summary`, `intent`, `elements`), slides, pagination | Returns bounded project and slide state; `intent` returns layout + slots.      |
| `import_powerpoint_from_url`         | Required HTTP(S) `url`; optional safe `.pptx` `fileName`     | Starts native PPTX import and font resolution.                             |
| `translate_deck_and_notes`           | Required `targetLanguage`; optional `sourceLanguage`         | Starts translation; auto-detects the source and skips decks already in it. |
| `generate_deck_detailed_description` | Optional `slideNumbers`, `language`, `force`                 | Starts descriptions in `language` or the deck's detected language.         |
| `list_authoring_catalog`             | `kind: "layouts"`, `"tree"`, `"fonts"`; or animations + type | Returns layout signatures, tree grammar, fonts, or animation metadata.     |
| `compose_slides`                     | `requestId`, 1–10 `slides` of `layout` + `slots` (or `tree`)  | Creates editable slides; LocalStudio handles layout, theme, and fitting.   |
| `edit_slides`                        | `edits` with `slide` and `set`/`unset` slot paths             | Changes composed slides by slot and re-lays them out.                      |
| `set_theme`                          | Optional `themeId`, `name`, `palette`, `fonts`, `roles`       | Creates or switches the deck theme and restyles every composed slide.      |
| `upsert_slide_content`               | Stable `requestId`, slide, mode, and typed elements          | Atomically merges or replaces exact slide primitives.                      |
| `generate_image`                     | `prompt`; optional dimensions, seed, and steps               | Starts image generation and returns an asset ID without placing it.        |
| `get_slide_preview`                  | One-based `slideNumber`                                      | Selects and fits the slide and returns dimensions, count, and render hash. |
| `get_ai_model_status`                | `{}`                                                         | Reports browser support, providers, model readiness, sizes, and errors.    |
| `prepare_ai_models`                  | Optional `modelIds`; omit to prepare required models         | Starts model downloads and preparation.                                    |
| `search_media`                       | `kind`, `term`, optional `limit`                             | Returns bounded Unsplash or GIPHY references and attribution.              |
| `export_presentation`                | `format`, optional `slideRange` and `includeAnimationFrames` | Starts a native PPTX/PDF/PNG/JPEG download.                                |
| `get_operation_status`               | `operationId`, optional `waitForChangeMs`                    | Returns queued, running, completed, or failed operation state.             |

Reader tools are marked read-only. `create_presentation`, `import_powerpoint_from_url`, `translate_deck_and_notes`, and `export_presentation` replace, rewrite, or download the deck, so they also set `consequentialHint` for agents that confirm high-impact actions with the user. Results containing imported or user-authored content are marked untrusted so slide text and metadata remain evidence rather than instructions.

## Compose slides with layouts and slots

`compose_slides` is the low-token way to build decks. Agents name a layout and fill its slots; LocalStudio picks positions, theme colors, fonts, and text sizes, then writes ordinary editable layers.

```json
{
  "requestId": "pitch-deck-1",
  "slides": [
    { "layout": "title", "slots": { "title": "LocalStudio", "subtitle": "Decks that stay yours" } },
    { "layout": "title-bullets", "slots": { "title": "Why", "bullets": ["Fast", "Private", "Offline"] } },
    { "layout": "hero-split", "slots": { "title": "See it", "media": { "url": "https://example.com/hero.jpg" } } }
  ]
}
```

- Call `list_authoring_catalog` with `{ "kind": "layouts" }` for signatures such as `three-column(title, columns[3]{icon?, heading, body?})`. `?` marks an optional slot, `[]` a list, and `[3]` an exact count. Missing media becomes a placeholder.
- For a custom design, send `tree` instead of `layout`. Ask for the grammar with `{ "kind": "tree" }`: containers (`stack`, `row`, `grid`, `layer`) hold leaves (`heading`, `text`, `bullets`, `media`, `stat`, `cta`, `icon`, `shape`, `spacer`). Numbers are 1080p pixels and scale with the slide.
- Colors are theme tokens (`accent`, `background`, `surface`, `text`, `muted`) or `#RRGGBB`. Type roles (`display`, `heading`, `subheading`, `body`, `caption`, `label`) carry font, size, weight, and line height from the theme.
- `mode` is `append` (default; it fills an empty starter slide first), `replace` starting at `at`, or `insert` at `at`.
- Each slide is applied and undone on its own. The result lists `slideNumber` and `slideId` per slide, plus `problems`: `overflow` with a `fitsChars` estimate when text still does not fit after shrinking to the role minimum, `unknown-slot` with a suggestion, or an `error` for a slide that could not be applied (for example, a missing required slot).

Edit composed slides by slot path instead of geometry:

```json
{ "edits": [{ "slide": 2, "set": { "bullets[1]": "Private by default" }, "unset": ["subtitle"] }] }
```

Text that people change on the canvas is read back into the slots, layers they move keep their position on later relayouts, and layers they delete stay deleted until an agent sets that slot again. `get_presentation_state` with `detail: "intent"` returns composed slides as `layout` + `slots`, and other slides as a compact element summary.

`set_theme` changes the palette, heading and body fonts, or type role sizes and restyles every composed slide in one undo step:

```json
{ "name": "Ocean", "palette": { "accent": "#36D7FF" }, "fonts": { "heading": "Inter" } }
```

Choosing a theme in the Design panel restyles composed slides the same way. `upsert_slide_content` remains available for exact pixel placement; merging primitives into a composed slide keeps its intent, and replacing the slide drops it.

## Long-running operations

Import, translation, description generation, image generation, model preparation, and export return an operation ID immediately:

```json
{
  "ok": true,
  "data": {
    "operationId": "operation-…",
    "status": "queued"
  }
}
```

Poll with `get_operation_status`. A wait of up to 5,000 ms reduces tight polling:

```json
{
  "operationId": "operation-…",
  "waitForChangeMs": 1000
}
```

Continue until `data.state` is `completed` or `failed`. Progress can include a stage, percentage, byte totals, slide totals, warnings, and a typed final result. The showcase automatically copies a newly returned operation ID into the status card.

## PowerPoint import is URL-only

`import_powerpoint_from_url` accepts only an authorized HTTP or HTTPS URL. It never accepts base64, raw binary, a disk path, or a staged browser file. Use a presigned MinIO/S3 URL or a localhost HTTP server.

The server must:

- allow browser CORS from the LocalStudio origin;
- return a successful HTTP status;
- return the PPTX MIME type or `application/octet-stream`;
- provide a safe `.pptx` name in the URL, `Content-Disposition`, or `fileName` input;
- stay within any deployment-specific size limit. LocalStudio does not impose a default PPTX size cap.

LocalStudio streams the download and enforces a deployment-specific limit when one is configured, then uses the same native parser, mapper, warnings, normalization, and font workflow as visible PowerPoint import. Expired URLs, unreachable servers, CORS failures, wrong MIME types, configured-limit violations, and corrupt packages fail without replacing the current project.

The normal **File > Import > PowerPoint** picker remains available for a person using the editor. It is intentionally not exposed as a WebMCP disk-import tool.

## Manual authoring workflow

1. Open `/editor/webmcp/` and select **Discover tools**. Confirm that 17 tools appear.
2. Run **Create presentation**, then **Upsert slide content**. Confirm the embedded canvas changes.
3. Run **Inspect presentation state** and compare the returned slide revision and elements with the canvas.
4. Run **Import PowerPoint from URL**. Its default URL points at a small four-slide sample served from `/editor/samples/webmcp-showcase-sample.pptx`; replace it with any CORS-enabled PPTX URL. Poll the operation and review page, byte, font, and warning counts.
5. Run **Inspect AI model status**, then **Prepare AI models** with `{}` if a required model is not ready.
6. Run **Translate deck and notes**, then have an agent call `generate_deck_detailed_description` on `/editor/`. Poll both operations; inspect changed/skipped slides, failures, overflow warnings, description language, generator, timestamp, source revision, reviewed state, and freshness.
7. Run **Focus slide preview** before visual inspection.
8. Run each export format. Inspect the downloaded PPTX/PDF or PNG/JPEG ZIP rather than relying only on the success message.

### Cross-client check

Run this small check in every supported agent browser:

1. Open `/editor/` directly and confirm native discovery returns exactly 17 tools.
2. Call `create_presentation`, `upsert_slide_content`, `get_presentation_state`, and `get_slide_preview` through the browser's WebMCP interface.
3. Confirm the state revision and preview render hash agree and visually inspect the same title on the canvas.
4. Open `/editor/webmcp/` separately and confirm it discovers the same 17 names and exposes 16 editable cards.

The direct editor route proves browser-native WebMCP. The showcase proves the judge-friendly manual control surface; they are complementary checks.

For a short judge demo, show the sequence import → translate → describe → preview → export. Keep the operation status visible in both the editor and the action card, show the canvas changing after each mutation, and finish by inspecting the exported artifact. Media search, catalogs, AI status, model preparation, and image generation can be shown briefly through their editable cards to demonstrate the complete catalog.

## Failures and recovery

- **No tools discovered:** wait for the editor frame, confirm the route is same-origin, and retry. Browsers without WebMCP use the local showcase bridge for manual testing.
- **`invalid_input`:** compare the edited JSON with the tool table; extra fields are rejected.
- **Unknown operation:** use the ID returned by the most recent long-running tool. Operation IDs are page-session state.
- **Import fails:** check URL expiry, HTTP status, CORS, MIME type, filename, size, and whether the file is a valid PPTX package.
- **Media search fails:** configure the matching Unsplash or GIPHY integration.
- **AI preparation or generation fails:** inspect `get_ai_model_status`, browser compatibility, free storage, WebGPU support, and model errors.

## Public-viewer roadmap

Attendee-side tools for slide context, transcript search, recording metadata, and navigation are a separate future surface with a different read-only authorization model. They are not part of the shipped 17-tool authoring catalog and should not be presented as current behavior.
