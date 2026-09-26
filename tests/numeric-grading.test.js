#!/usr/bin/env node
// Test the actual deterministic grading fast path; unsupported syntax must defer.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
const start = src.indexOf('function _tryNumericGrade(');
const end = src.indexOf('\nfunction ', start + 1);
const context = {};
vm.runInNewContext(src.slice(start, end), context);
let passed = 0, failed = 0;
function check(name, condition) {
  if (condition) passed++;
  else { failed++; console.error('FAIL: ' + name); }
}
function grade(expected, actual) { return context._tryNumericGrade({ answer: expected }, actual); }
for (const [expected, actual] of [
  ['1/2', '1/3'], ['2x + 1', '2'], ['42', '42 is my wrong guess'],
  ['42 kg', '42'], ['42', '42kg'], ['1', '1 0'], ['1 0', '10'],
  ['100', '1,00'], ['1,00', '100'], ['1000', '1,,000'], ['1', '1,'],
  ['1', '1e'], ['1', '1e+'], ['1', '0x1'], ['1', '1%'],
  ['Infinity', 'Infinity'], ['NaN', 'NaN'], ['1e309', '1e309'],
  ['1e-400', '0'], ['0', '1e-400'], ['5e-324', '6e-324'],
  ['1', ''], ['', '0'], [null, '0'], ['1', null], ['1', true],
]) check('unsupported tokens defer: ' + expected + ' / ' + actual, grade(expected, actual) === null);
for (const [expected, actual] of [
  ['42', '42'], [' 42 ', ' +42 '], ['1,234.5', '1234.5'],
  ['1234567', '1,234,567'], ['.5', '0.5'], ['-0.5', '-.5'],
  ['1.', '1'], ['1e3', '1000'], ['-2.5E-3', '-0.0025'],
  [0, '0'], ['0', '-0'], ['1e-300', '1e-300'], ['1e308', '1e308'],
  ['100', '100.05'], ['1e-12', '1.0005e-12'],
]) check('correct supported value: ' + expected + ' / ' + actual, grade(expected, actual)?.correct === true);
for (const [expected, actual] of [
  ['42', '43'], ['100', '101'], ['0', '0.0001'], ['1e-12', '0'],
  ['1e-300', '2e-300'], ['1e308', '-1e308'],
]) check('incorrect supported value: ' + expected + ' / ' + actual, grade(expected, actual)?.correct === false);
console.log('numeric-grading.test.js: ' + passed + ' passed, ' + failed + ' failed');
process.exitCode = failed ? 1 : 0;
