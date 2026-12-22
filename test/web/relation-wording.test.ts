import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { derive } from '../../src/web/app/derived.ts';
import { SymmetryCard } from '../../src/web/views/health/SymmetryCard.tsx';
import { KpiRow } from '../../src/web/views/overview/KpiRow.tsx';
import { computeStats } from '../../src/web/views/overview/stats.ts';
import { relation, webModel, webPage } from './model.ts';

// `references` has an inverse, but a runbook's single declaration is complete; the entity pair misses one.
const model = webModel({
  pages: [webPage('entities/a'), webPage('entities/b'), webPage('runbooks/r', { type: 'meta', kind: 'runbook' })],
  relations: [
    relation('runbooks/r', 'references', 'entities/a', null, { hasInverse: true }),
    relation('entities/a', 'references', 'entities/b', null, { hasInverse: true, expectedOnFrom: true, expectedOnTo: true }),
  ],
});

describe('wording of the relation counts', () => {
  it('calls a relation complete, not declared on both pages, in the overview tile', () => {
    const html = renderToStaticMarkup(createElement(KpiRow, { stats: computeStats(derive(model)), hot: null }));
    expect(html).toContain('<strong>50%</strong> complete');
    expect(html).not.toMatch(/both pages/i);
  });

  it('counts missing declarations, not single ones, in the symmetry card', () => {
    const html = renderToStaticMarkup(createElement(SymmetryCard, { relations: model.relations, onPick: () => {} }));
    expect(html).toContain('1 of 2 relations whose predicate has an inverse miss a declaration the schema wants');
    expect(html).toContain('2 relations, 1 complete, 1 missing referenced_by: on the target');
    expect(html).not.toMatch(/both pages|on one page only/i);
  });
});
