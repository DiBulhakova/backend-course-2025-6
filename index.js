// main file
//Приймати аргументи --host, --port, --cache
const { Command } = require('commander');
const program = new Command();

program
  .requiredOption('-h, --host <host>', 'Server host')
  .requiredOption('-p, --port <port>', 'Server port', v => parseInt(v, 10))
  .requiredOption('-c, --cache <dir>', 'Cache directory');

program.parse(process.argv);
const { host, port, cache } = program.opts();


//Створити директорію кешу
const fs = require('fs');
const path = require('path');

const CACHE_DIR = path.resolve(cache);
if (!fs.existsSync(CACHE_DIR)) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
}



//Запустити веб-сервер через модуль http
const http = require('http');
const express = require('express');

const app = express();
//маршрути
const server = http.createServer(app);
server.listen(port, host, () => {
  console.log(`Server running at http://${host}:${port}/`);
});
