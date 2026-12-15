const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const { initSchema, seedIfEmpty } = require('./schema');

const dbPath = path.resolve(__dirname, process.env.SQLITE_DATABASE_PATH || 'database.sqlite');
const db = new sqlite3.Database(dbPath);

const run = async () => {
  console.log("Initializing database schema...");
  await initSchema(db);
  await seedIfEmpty(db);
  db.close();
  console.log("Initialization complete.");
};

run();
