# Ответы

[Открыть сайт](https://fivol.github.io/answers/)

ИИ-агенты сопоставили взгляды авторов сотен книг, чтобы ответить на вечные вопросы. В каждом ответе можно открыть идеи и прочитать короткие цитаты с указанием авторов и книг.

## Local preview

The repository is self-contained. Python 3.10+ and the standard library are enough.

```sh
python3 tools/build.py
python3 -m http.server 8080 --directory dist
```

Open http://localhost:8080/. The HTML contains the first five questions. The carousel keeps at most five cards mounted and pre-decodes artwork for two questions in either direction. The remaining questions and artwork load on demand. A wheel gesture moves the cards continuously and settles on release. The reader keeps breadcrumbs and desktop source tabs visible.

## Editing and publishing

- Edit the frontend in `site/` and public text in `content/`. Keep answers in `a/`, categories in `c/`. The question order and artwork references live in `order.json`. Changes imported from the authoring workspace replace the public content snapshot.
- For a fresh catalogue from the local authoring project, run the following from the root of this checkout. Only the local machine needs the private source folder. The workflow never accesses the original library.

```sh
python3 tools/sync.py ../book-graph/variants/answers
python3 tools/build.py
git add -- content
git diff --cached --stat
git diff --cached -- content/a
git commit -m "Update the public catalogue"
git push origin main
```

Review the staged excerpts and attributions before committing. The importer selects only reader-facing fields and shortens long passages to at most 340 characters, marking omissions with ellipses. It never imports entire books, private conversations, credentials or runtime configuration. Counts include citations where they occur across completed answers. Only completed answers enter the public catalogue. The import skips unfinished material, empty sections and empty categories. The build rejects partial entries. The public question form saves drafts in the browser or opens GitHub Issues for explicit public submission.

## Deployment and domains

The Pages workflow validates the catalogue, creates compact JSON and versioned JS/CSS, and deploys only `dist/` on pushes to `main`. See [deployments](https://github.com/fivol/answers/actions/workflows/pages.yml). A failed build leaves the last successful deployment in place.

Configure a custom domain under [Settings → Pages](https://github.com/fivol/answers/settings/pages). Follow the DNS instructions there and enable HTTPS once the certificate is ready. All website assets and data use relative URLs, including on nested hash routes. The default Pages path and a custom hostname use the same build. Favourites and drafts are local to the browser origin.

Golos Text and Literata are distributed with their SIL Open Font License files in `site/fonts/`.

The feed uses [wheel-gestures 2.3.0](https://www.npmjs.com/package/wheel-gestures/v/2.3.0) for trackpad inertia. The browser module and its MIT license are bundled in `site/vendor/`.
