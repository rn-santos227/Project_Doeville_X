# Studio components

Open **Components** in the studio drawer to try the live examples. Studio controls use native HTML so forms retain keyboard navigation, labels, validation, and submission behavior.

| Component | Markup and styles |
| --- | --- |
| Button or link | Apply `ui-button` to a `<button>` or `<a>`. Add `ui-button--primary`, `ui-button--quiet`, `ui-button--danger`, `ui-button--small`, or `ui-button--icon` as needed. Give icon buttons an accessible label and action buttons an explicit `type`. Use `createButton` from `frontend/components/ui-button/ui-button.component.ts` for buttons created in TypeScript. |
| Text field, dropdown, or textarea | Use `ui-field` to group a `ui-label`, a native control with `ui-control`, and a `ui-help` paragraph. Associate the label with the input. Use `aria-describedby` to link help or errors to the field, and `aria-invalid="true"` with `ui-error` for errors found by the application. |
| Checkbox or radio group | Use `fieldset.ui-choice-group` and a legend. Wrap each `input.ui-checkbox` or `input.ui-radio` and its text in `label.ui-choice`. Give radios in one group the same `name` and different values. |
| Card | Wrap the section with `ui-card`. Use `ui-card-header`, `ui-card-body`, and `ui-card-footer` where needed. |
| Accordion | Place `details.ui-accordion-item` elements inside `ui-accordion`. Use a native `summary` for the title and `ui-accordion-body` for the content. |
| Feedback | Use `ui-badge` for short statuses, `ui-alert` for messages, `ui-empty` when there is no content, and native `progress.ui-progress` for measured progress. Set a badge or alert `data-tone` to `info`, `success`, `warning`, or `danger`. Use `role="alert"` for errors that appear after an action and `role="status"` for ordinary updates. |
| Modal | Put the content in an HTML template and call `createModal` from `frontend/components/ui-modal/ui-modal.component.ts`. Use a button with `data-modal-open="your-dialog-id"`, `aria-haspopup="dialog"`, and `aria-controls="your-dialog-id"`. Add `data-modal-dismiss` to cancel or close buttons. |
| Layout | Use `ui-stack` for vertical groups and `ui-row` for wrapping horizontal actions. Feature layouts live in the workspace stylesheet. |

Each folder under `frontend/components/` pairs a `*.component.html` fragment with its own SCSS. Native controls use HTML and SCSS. Components such as buttons created from code and modals also expose a TypeScript module. Colors, spacing, and control sizes live in `frontend/styles/_tokens.scss`.

## Starter workspace

Add a drawer link in `frontend/index.html` and put the matching workspace in `frontend/workspaces/sprite-settings/sprite-settings.html`. Include the fragment in `<main>` with `<!-- include:workspaces/sprite-settings/sprite-settings.html -->`. The frontend build expands includes from `frontend/`. Keep the `data-view` value, URL fragment, and `view-` section ID in sync. Give fields and headings workspace-specific IDs, and use title case in navigation labels.

```html
<!-- In the drawer's Tools group -->
<a href="#sprite-settings" data-view="sprite-settings" aria-label="Sprite Settings">
  <span class="drawer-icon" aria-hidden="true">◆</span>
  <span class="drawer-text">Sprite Settings</span>
</a>

<!-- In the studio's main element -->
<section class="workspace" id="view-sprite-settings" aria-labelledby="sprite-settings-title" hidden>
  <header class="workspace-heading">
    <h1 id="sprite-settings-title">Sprite Settings</h1>
  </header>
  <form id="sprite-settings-form" class="ui-card">
    <header class="ui-card-header"><h2>Identity</h2></header>
    <div class="ui-card-body ui-field">
      <label class="ui-label" for="sprite-settings-name">Name</label>
      <input class="ui-control" id="sprite-settings-name" name="name" required
             aria-describedby="sprite-settings-name-help">
      <p class="ui-help" id="sprite-settings-name-help">A name you can find in the asset library.</p>
    </div>
    <footer class="ui-card-footer">
      <p class="ui-help" id="sprite-settings-feedback" role="status"></p>
      <button class="ui-button ui-button--primary" type="submit">Preview settings</button>
    </footer>
  </form>
</section>
```

Put workspace-specific behavior in `frontend/workspaces/sprite-settings/sprite-settings.ts`:

```ts
export function mountSpriteSettings() {
  const form = document.querySelector<HTMLFormElement>("#sprite-settings-form")!;
  const feedback = document.getElementById("sprite-settings-feedback")!;
  form.addEventListener("submit", event => {
    event.preventDefault();
    const name = new FormData(form).get("name");
    feedback.textContent = `Sprite name: ${name}`;
  });
}
```

In `frontend/studio.ts`, declare `let spriteSettings: Promise<void> | undefined` with the other workspace loaders. Add this to the existing `startNavigation` callback so listeners are mounted once:

```ts
if (view === "sprite-settings") {
  spriteSettings ??= import("./workspaces/sprite-settings/sprite-settings.js").then(module => module.mountSpriteSettings()).catch(error => {
    spriteSettings = undefined;
    showError(error);
  });
}
```

Keep HTTP calls in `frontend/services/`, reusable UI state in `frontend/composables/`, and request and response types in `shared/`. The server exposes compiled JavaScript and CSS under `/frontend/`.
