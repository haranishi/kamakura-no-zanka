import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { destination, golden } from '../Studio/people-golden.mjs';

test('町の人の見本が通し版と一致する', () => {
	assert.equal(readFileSync(destination, 'utf8'), golden());
});
