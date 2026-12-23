// Jest does not read `projects` inside a project, so the dashboard's two are
// listed here one by one.
const dashboard = require('./apps/dashboard/jest.config.cjs');

module.exports = {
  projects: ['<rootDir>/packages/*', ...dashboard.projects],
};
