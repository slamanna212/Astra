import { screen } from '@testing-library/react';
import { render } from '../../../test/render';
import { TestsBody } from './TestsBody';
import { expect, it } from 'vitest';
import { adaptTests } from './testRuns';

function parse(output: string, command = 'pytest -q', exit_code?: number) {
  return adaptTests({ output, exit_code }, { command });
}

it('keeps complete pytest runs and exceptional outcomes separate, ignoring incidental counts', () => {
  const card = parse('log: 99 passed\n=== 2 failed, 1 error, 3 xfailed, 4 xpassed in 0.4s ===\n5 passed in 1s', 'uv run pytest; pytest', 0);
  expect(card?.rows.map(({ Run, Result, Count }) => [Run, Result, Count])).toEqual([
    ['1', 'failed', '2'], ['1', 'errors', '1'], ['1', 'xfailed', '3'], ['1', 'xpassed', '4'], ['2', 'passed', '5'],
  ]);
});

it('separates ANSI Vitest files, tests, and Jest suites from different runs', () => {
  const card = parse('\x1b[32m Test Files  1 passed (1)\x1b[0m\n Tests  2 failed | 3 passed (5)\nTest Suites: 1 failed, 1 total\nTests: 2 failed, 2 total', 'npm test', 1);
  expect(card?.rows.map(({ Run, Suite, Count }) => [Run, Suite, Count])).toEqual([
    ['1', 'Test Files', '1'], ['1', 'Tests', '2'], ['1', 'Tests', '3'], ['2', 'Test Suites', '1'], ['2', 'Tests', '2'],
  ]);
  render(<TestsBody rows={card!.rows} />);
  expect(screen.getAllByRole('img')).toHaveLength(4);
  expect(screen.getByText(/command exit: 1/i)).toBeInTheDocument();
});

it('renders errors and expected outcomes independently even with exit zero', () => {
  const card = parse('1 failed, 2 errors, 3 xfailed, 4 xpassed in 1s\n5 passed in 1s', 'pytest; pytest', 0);
  render(<TestsBody rows={card!.rows} />);
  expect(screen.getByText(/command exit: 0/i)).toBeInTheDocument();
  expect(screen.getByRole('img', { name: '1 failed, 2 errors, 3 xfailed, 4 xpassed' })).toBeInTheDocument();
  expect(screen.getByRole('img', { name: '5 passed' })).toBeInTheDocument();
});

it('keeps Vitest unhandled errors visible even when tests passed', () => {
  const card = parse('Test Files  1 passed (1)\nTests  2 passed (2)\nErrors  1 error', 'npx vitest run', 1);
  expect(card?.rows.at(-1)).toMatchObject({ Run: '1', Result: 'errors', Count: '1' });
});

it.each([
  ['pytest', '1 passed in 1s\nno tests ran in 0.1s'],
  ['pytest', '1 passed in 1s\n[output truncated]'],
  ['pytest', 'logs say 5 passed'], ['echo pytest', '1 passed in 1s'], ['pytest', '1 passed, 2 passed in 1s'],
  ['vitest', 'Test Files  1 passed (1)'], ['vitest', 'Tests  2 passed (3)'],
  ['npm test', 'Tests: 1 passed, 1 total\nTests: 2 failed, ...'], ['pytest', '1 passed in 1s\n2 failed, ...'],
])('leaves ambiguous output raw: %s %s', (command, output) => expect(parse(output, command)).toBeNull());
