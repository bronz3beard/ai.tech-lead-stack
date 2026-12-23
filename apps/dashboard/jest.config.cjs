const fs = require('node:fs');
const path = require('node:path');
const base = require('./jest.base.cjs');

const site = {
  ...base,
  displayName: 'site',
  testPathIgnorePatterns: [
    ...base.testPathIgnorePatterns,
    '/src/lab/',
    '/src/app/\\(lab\\)/',
  ],
};

// The parentheses are escaped because a plain "(lab)" matches a folder named
// "lab", so those tests would run in neither project.
const lab = {
  ...base,
  displayName: 'lab',
  setupFilesAfterEnv: [
    ...base.setupFilesAfterEnv,
    '<rootDir>/src/lab/jest.lab-setup.ts',
  ],
  testMatch: [
    '<rootDir>/src/lab/**/*.test.[jt]s?(x)',
    '<rootDir>/src/app/\\(lab\\)/**/*.test.[jt]s?(x)',
  ],
};

// The decoupling CI job deletes src/lab. Naming its setup file then would stop
// Jest before any test ran.
const hasLab = fs.existsSync(path.join(__dirname, 'src/lab'));

/** @type {import("jest").Config} **/
module.exports = { projects: [site, ...(hasLab ? [lab] : [])] };
