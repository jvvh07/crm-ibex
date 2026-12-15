'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadPipelineBuilder() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'pipeline-builder.js'), 'utf8');
  const context = {
    window: {},
    document: { addEventListener: () => {} },
    localStorage: { getItem: () => null, setItem: () => {} },
    console,
    setTimeout,
    clearTimeout,
  };
  const exportableSource = source.replace(
    '  /* ── Bootstrap ─────────────────────────────────────────────────────────── */',
    '  globalThis.__PipelineBuilder = PipelineBuilder;\n\n  /* ── Bootstrap ─────────────────────────────────────────────────────────── */',
  );
  vm.runInNewContext(exportableSource, context);
  return context.__PipelineBuilder;
}

test('desmarcar o pipeline padrão restaura o checkbox, pois a regra exige um padrão', () => {
  const PipelineBuilder = loadPipelineBuilder();
  let editorRenders = 0;
  const pipeline = { id: 'principal', name: 'Comercial', isDefault: true };
  const controller = {
    _pipelines: [pipeline],
    _renderEditor: () => { editorRenders += 1; },
  };

  PipelineBuilder.prototype._setAsDefault.call(controller, pipeline.id, false);

  assert.equal(pipeline.isDefault, true);
  assert.equal(editorRenders, 1);
});
