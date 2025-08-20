const sqlite3 = require('sqlite3').verbose();
const { open } = require('sqlite');
const path = require('path');

async function openDb(filename) {
  const db = await open({
    filename: filename || './leave.db',
    driver: sqlite3.Database
  });
  return db;
}

async function run(db, sql, params = []) {
  return db.run(sql, params);
}

async function get(db, sql, params = []) {
  return db.get(sql, params);
}

async function all(db, sql, params = []) {
  return db.all(sql, params);
}

module.exports = { openDb, run, get, all };
