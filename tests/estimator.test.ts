import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateProductionDuration } from '../lib/estimator';

const PRINTER = { throughputPagesPerHour: 600, setupMinutes: 5 }; // 10 pages/minute

test('estimates setup + total pages divided by configured throughput', () => {
  const estimate = estimateProductionDuration(4, 50, PRINTER);
  assert.ok(estimate);
  assert.equal(estimate.totalPages, 200);
  assert.equal(estimate.exactMinutes, 25);
  assert.equal(estimate.estimatedMinutes, 25);
  assert.match(estimate.explanation, /5 min setup \+ 50 × 4 pages \(200 pages\) at 600 pages\/hour = 25 min/);
});

test('rounds up to the scheduler five-minute slot', () => {
  // 120 pages at 10 pages/min = 12 min + 5 setup = 17 min -> 20 min slot.
  const estimate = estimateProductionDuration(6, 20, PRINTER);
  assert.ok(estimate);
  assert.equal(estimate.totalPages, 120);
  assert.equal(estimate.exactMinutes, 17);
  assert.equal(estimate.estimatedMinutes, 20);
  assert.match(estimate.explanation, /rounded up from 17 min to the next 5-minute slot/);

  // 1 page, no setup: 0.1 min still rounds up to one five-minute slot.
  const tiny = estimateProductionDuration(1, 1, { throughputPagesPerHour: 600, setupMinutes: 0 });
  assert.ok(tiny);
  assert.equal(tiny.exactMinutes, 0.1);
  assert.equal(tiny.estimatedMinutes, 5);

  // Exact slot boundary stays unchanged.
  const exact = estimateProductionDuration(5, 10, { throughputPagesPerHour: 600, setupMinutes: 5 });
  assert.ok(exact);
  assert.equal(exact.exactMinutes, 10);
  assert.equal(exact.estimatedMinutes, 10);
  assert.match(exact.explanation, /exact 5-minute slot/);
});

test('respects different configured speeds and setup allowances', () => {
  // 300 pages at 300/hour = 60 min + 10 setup = 70.
  const slow = estimateProductionDuration(3, 100, { throughputPagesPerHour: 300, setupMinutes: 10 });
  assert.ok(slow);
  assert.equal(slow.estimatedMinutes, 70);

  // 50 pages at 1200/hour = 2.5 min + 2 setup = 4.5 -> 5 min.
  const fast = estimateProductionDuration(1, 50, { throughputPagesPerHour: 1200, setupMinutes: 2 });
  assert.ok(fast);
  assert.equal(fast.exactMinutes, 4.5);
  assert.equal(fast.estimatedMinutes, 5);
});

test('returns null when copies, pages or machine settings are missing or invalid', () => {
  assert.equal(estimateProductionDuration(null, 50, PRINTER), null);
  assert.equal(estimateProductionDuration(4, null, PRINTER), null);
  assert.equal(estimateProductionDuration(undefined, undefined, PRINTER), null);
  assert.equal(estimateProductionDuration(0, 50, PRINTER), null);
  assert.equal(estimateProductionDuration(4, -1, PRINTER), null);
  assert.equal(estimateProductionDuration(4.5, 50, PRINTER), null);
  assert.equal(estimateProductionDuration(5001, 1, PRINTER), null); // > 5000 page guard
  assert.equal(estimateProductionDuration(4, 50, { throughputPagesPerHour: 0, setupMinutes: 5 }), null);
  assert.equal(estimateProductionDuration(4, 50, { throughputPagesPerHour: 600, setupMinutes: -1 }), null);
  assert.equal(estimateProductionDuration(4, 50, null), null);
});

test('copies and pages are distinct inputs, not interchangeable', () => {
  const manyCopiesSmallDoc = estimateProductionDuration(2, 100, PRINTER); // 200 pages
  const fewCopiesLargeDoc = estimateProductionDuration(100, 2, PRINTER); // 200 pages
  assert.ok(manyCopiesSmallDoc && fewCopiesLargeDoc);
  assert.equal(manyCopiesSmallDoc.totalPages, 200);
  assert.equal(fewCopiesLargeDoc.totalPages, 200);
  assert.equal(manyCopiesSmallDoc.estimatedMinutes, 25);
  assert.equal(fewCopiesLargeDoc.estimatedMinutes, 25);
  assert.equal(manyCopiesSmallDoc.copies, 100);
  assert.equal(manyCopiesSmallDoc.pagesPerDocument, 2);
  assert.equal(fewCopiesLargeDoc.copies, 2);
  assert.equal(fewCopiesLargeDoc.pagesPerDocument, 100);
});
