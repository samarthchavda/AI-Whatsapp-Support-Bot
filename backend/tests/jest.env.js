// Tests must never reach a real database. Some modules call dotenv.config(),
// which would load backend/.env (the production MONGODB_URI). dotenv never
// overrides a variable that is already set, so blanking it here keeps every
// test offline unless a test opts in with a local URI on purpose.
process.env.MONGODB_URI = process.env.TEST_MONGODB_URI || '';
