import assert from "node:assert/strict";
import test from "node:test";

import { SUPPORTED_DIAGRAMS, diagramFailures, renderDiagrams } from "../../src/node/diagram.mjs";

test("supported diagram types render to self-contained inline SVG", () => {
  const charts = [
    'flowchart LR\n  A["Start"] --> B["Done"]',
    "sequenceDiagram\n  participant A as Agent\n  participant P as pane\n  A->>P: Open document",
    "stateDiagram-v2\n  [*] --> Ready\n  Ready --> Done: render",
    "classDiagram\n  Animal <|-- Duck",
    "erDiagram\n  CUSTOMER ||--o{ ORDER : places",
    "xychart-beta\n  x-axis [one, two]\n  bar [1, 2]",
  ];
  const results = renderDiagrams(charts);
  assert.equal(results.length, charts.length);
  for (const result of results) {
    assert.match(result.svg, /^<svg[\s>]/);
    assert.doesNotMatch(result.svg, /@import|fonts\.googleapis\.com/);
  }
});

test("diagram labels cannot inject markup", () => {
  const [result] = renderDiagrams([
    'flowchart LR\n  A["<script>alert(1)</script>"] --> B["safe"]',
  ]);
  assert.doesNotMatch(result.svg, /<script/i);
  assert.match(result.svg, /&lt;script&gt;/);
});

test("multiple inline diagrams do not reuse SVG identifiers", () => {
  const results = renderDiagrams([
    "flowchart LR\n  A --> B",
    "flowchart LR\n  C --> D",
  ]);
  assert.match(results[0].svg, /id="pane-diagram-0-arrowhead"/);
  assert.match(results[0].svg, /url\(#pane-diagram-0-arrowhead\)/);
  assert.match(results[1].svg, /id="pane-diagram-1-arrowhead"/);
  assert.match(results[1].svg, /url\(#pane-diagram-1-arrowhead\)/);
  const ids = results.flatMap((result) =>
    Array.from(result.svg.matchAll(/\bid="([^"]+)"/g), (match) => match[1]),
  );
  assert.equal(new Set(ids).size, ids.length);
});

test("a malformed diagram becomes a visible per-diagram error", () => {
  const [result] = renderDiagrams(["not a diagram"]);
  assert.equal(typeof result.error, "string");
  assert.ok(result.error.length > 0);
});

test("the supported list names exactly the types the renderer accepts", () => {
  const samples = {
    "flowchart/graph": ["flowchart LR\n  A --> B", "graph TD\n  A --> B"],
    "stateDiagram-v2": ["stateDiagram-v2\n  [*] --> A"],
    sequenceDiagram: ["sequenceDiagram\n  A->>B: hi"],
    classDiagram: ["classDiagram\n  class A"],
    erDiagram: ["erDiagram\n  A ||--o{ B : has"],
    "xychart-beta": ['xychart-beta\n  x-axis ["a", "b"]\n  bar [1, 2]'],
  };
  assert.deepEqual(SUPPORTED_DIAGRAMS.split(", "), Object.keys(samples));
  for (const charts of Object.values(samples)) {
    for (const result of renderDiagrams(charts)) assert.match(result.svg ?? result.error, /<svg/);
  }
  for (const unsupported of ["pie showData\n  \"A\" : 1", "gantt\n  title x", "journey", "mindmap"]) {
    const [result] = renderDiagrams([unsupported]);
    assert.match(result.error, /Invalid mermaid header/);
  }
});

test("failures are reported by 1-based number with the first source line", () => {
  const charts = ["flowchart LR\n  A --> B", "\n  pie showData\n  \"A\" : 1"];
  const failures = diagramFailures(charts, renderDiagrams(charts));
  assert.equal(failures.length, 1);
  assert.match(failures[0], /^diagram 2 failed \(pie showData\): Invalid mermaid header/);
  assert.deepEqual(diagramFailures(charts.slice(0, 1), renderDiagrams(charts.slice(0, 1))), []);
});
