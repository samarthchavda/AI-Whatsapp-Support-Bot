module.exports = {
  testEnvironment: 'node',
  setupFiles: ['<rootDir>/tests/jest.env.js'],
  roots: ['<rootDir>/tests'],
  collectCoverageFrom: ['services/**/*.js', 'controllers/**/*.js'],
  coveragePathIgnorePatterns: ['/node_modules/'],
  verbose: true
};
