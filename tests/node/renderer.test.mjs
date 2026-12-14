import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "../..");
const renderer = path.join(root, "bin/mdrender.mjs");

function render(t, markdown, name = "document.md") {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "iterm-pane-render-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const source = path.join(directory, name);
  fs.writeFileSync(source, markdown);
  const output = execFileSync(process.execPath, [renderer, source, "--no-open"], {
    encoding: "utf8",
  }).trim();
  return fs.readFileSync(output, "utf8");
}

test("renderer writes self-contained HTML with safe raw markup", (t) => {
  const html = render(
    t,
    "# Safe title </title><script>bad()</script>\n\n<script>bad()</script>\n\n```text\ncopy me\n```\n",
  );
  assert.match(html, /button\.className="copy-button"/);
  assert.doesNotMatch(html, /<script>bad\(\)<\/script>/);
  assert.match(
    html,
    /<title>Safe title &lt;\/title&gt;&lt;script&gt;bad\(\)&lt;\/script&gt;<\/title>/,
  );
});

test("a long code line wraps on screen without gaining a newline", (t) => {
  const long = `curl -X POST https://example.test/v1/${"a".repeat(300)}`;
  const html = render(t, `\`\`\`text\n${long}\nsecond line\n\`\`\`\n`);
  // Soft wrap is presentation, so nothing horizontal to scroll...
  assert.match(html, /\bpre\{[^}]*white-space:pre-wrap/);
  assert.doesNotMatch(html, /\bpre\{[^}]*overflow-x:auto/);
  // ...and the text the copy button reads still has only the author's breaks.
  assert.ok(html.includes(`${long}\nsecond line\n</code>`));
});

test("a document with no heading is titled by its file name", (t) => {
  const html = render(t, "---\nid: x\n---\n\nbody\n", "24-takes-the-release.md");
  assert.match(html, /<title>24-takes-the-release<\/title>/);
});

test("an uppercase .MD extension is stripped from the fallback title", (t) => {
  const html = render(t, "body\n", "NOTES.MD");
  assert.match(html, /<title>NOTES<\/title>/);
});

test("a Mermaid diagram reaches the page as inline SVG", (t) => {
  const html = render(t, "# Chart\n\n```mermaid\nflowchart LR\n  A --> B\n```\n");
  assert.match(html, /<figure class="diagram">/);
  assert.match(html, /<svg/);
  assert.doesNotMatch(html, /diagram error/);
  assert.doesNotMatch(html, /data-index/);
});

function renderFailing(t, markdown, existingHtml) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "iterm-pane-render-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const source = path.join(directory, "document.md");
  const output = path.join(directory, "document.html");
  fs.writeFileSync(source, markdown);
  if (existingHtml !== undefined) fs.writeFileSync(output, existingHtml);
  const result = spawnSync(process.execPath, [renderer, source, "--no-open"], {
    encoding: "utf8",
  });
  return { result, directory, output };
}

test("a malformed Mermaid block fails the render and writes no page", (t) => {
  const { result, directory } = renderFailing(t, "# Chart\n\n```mermaid\nnot a diagram\n```\n");
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^mdrender: diagram 1 failed \(not a diagram\): Invalid mermaid header/m);
  assert.deepEqual(fs.readdirSync(directory), ["document.md"]);
});

test("a pie chart is named, with the supported types, and is not rendered", (t) => {
  const { result, directory } = renderFailing(
    t,
    '# Chart\n\n```mermaid\npie showData\n  title Share\n  "A" : 1\n```\n',
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^mdrender: diagram 1 failed \(pie showData\): Invalid mermaid header: "pie showData"/m);
  assert.match(
    result.stderr,
    /^mdrender: supported diagram types: flowchart\/graph, stateDiagram-v2, sequenceDiagram, classDiagram, erDiagram, xychart-beta\./m,
  );
  assert.deepEqual(fs.readdirSync(directory), ["document.md"]);
});

test("every failed diagram is listed by its own number, and the good ones do not hide them", (t) => {
  const { result } = renderFailing(
    t,
    "```mermaid\nflowchart LR\n  A --> B\n```\n\n```mermaid\npie\n```\n\n```mermaid\ngantt\n```\n",
  );
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stderr, /diagram 1 failed/);
  assert.match(result.stderr, /diagram 2 failed \(pie\)/);
  assert.match(result.stderr, /diagram 3 failed \(gantt\)/);
});

test("a failed render leaves the previous page untouched", (t) => {
  const { result, output } = renderFailing(t, "```mermaid\npie\n```\n", "<p>previous</p>");
  assert.equal(result.status, 1);
  assert.equal(fs.readFileSync(output, "utf8"), "<p>previous</p>");
});
