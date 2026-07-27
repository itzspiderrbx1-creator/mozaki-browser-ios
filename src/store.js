const fs = require('fs');
const path = require('path');
const { app } = require('electron');

function filePath(name) {
  return path.join(app.getPath('userData'), name);
}

function load(name, fallback) {
  try {
    const raw = fs.readFileSync(filePath(name), 'utf-8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function save(name, data) {
  try {
    fs.writeFileSync(filePath(name), JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error('Не удалось сохранить', name, err);
  }
}

module.exports = { load, save };
